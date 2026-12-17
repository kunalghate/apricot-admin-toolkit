package main

// SFTP and FTP/FTPS servers: saved settings, connections, browsing, listing and reading.

import (
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jlaffaye/ftp"
	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
)

type ServerCredentials struct {
	Password   string `json:"password,omitempty"`
	PrivateKey string `json:"privateKey,omitempty"`
	Passphrase string `json:"passphrase,omitempty"`
	// ShareFile: the user's API key.
	ClientID     string `json:"clientId,omitempty"`
	ClientSecret string `json:"clientSecret,omitempty"`
}

type ServerSettings struct {
	Protocol string `json:"protocol"`
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Username string `json:"username"`
	Auth     string `json:"auth"`
}

func serverSecretName(id string) string { return "server:" + id }

func addServer(name string, s ServerSettings, creds ServerCredentials, hostKey *string) (FileServer, error) {
	server := FileServer{ID: newID(), Name: name, Protocol: s.Protocol, Host: s.Host, Port: s.Port, Username: s.Username, Auth: s.Auth, HostKey: hostKey, CreatedAt: nowISO()}
	b, _ := json.Marshal(creds)
	setSecret(serverSecretName(server.ID), string(b))
	return server, saveServers(append(listServers(), server))
}

func removeServer(id string) error {
	closeRemote(id)
	forgetShareFileFolders(id)
	deleteSecret(serverSecretName(id))
	kept := []FileServer{}
	for _, s := range listServers() {
		if s.ID != id {
			kept = append(kept, s)
		}
	}
	return saveServers(kept)
}

func credentialsFor(id string) (ServerCredentials, error) {
	var c ServerCredentials
	raw := getSecret(serverSecretName(id))
	if raw == "" {
		return c, fileErr("The saved password for this file server is missing. Remove the server and add it again.", "missing_secret")
	}
	err := json.Unmarshal([]byte(raw), &c)
	return c, err
}

var (
	reScheme   = regexp.MustCompile(`(?i)^(s?ftps?)://`)
	reHostPort = regexp.MustCompile(`^(.+):(\d+)$`)
)

func normalizeSettings(in map[string]any) (ServerSettings, error) {
	protocol := stringify(in["protocol"])
	if protocol == sharefileProtocol && sharefileEnabled() {
		host, err := sharefileHost(stringify(in["host"]))
		if err != nil {
			return ServerSettings{}, err
		}
		username := strings.TrimSpace(stringify(in["username"]))
		if username == "" {
			return ServerSettings{}, fileErr("Enter the email address you sign in to ShareFile with.")
		}
		return ServerSettings{Protocol: protocol, Host: host, Port: 443, Username: username, Auth: "password"}, nil
	}
	if protocol != "ftp" && protocol != "ftps" {
		protocol = "sftp"
	}
	// People often paste "sftp://host" or "host:2222".
	host := reScheme.ReplaceAllString(strings.TrimSpace(stringify(in["host"])), "")
	if i := strings.Index(host, "/"); i >= 0 {
		host = host[:i]
	}
	port := toInt(in["port"])
	if m := reHostPort.FindStringSubmatch(host); m != nil {
		host = m[1]
		if port == 0 {
			port, _ = strconv.Atoi(m[2])
		}
	}
	if host == "" {
		return ServerSettings{}, fileErr("Enter the address of the file server.")
	}
	username := strings.TrimSpace(stringify(in["username"]))
	if username == "" {
		return ServerSettings{}, fileErr("Enter the user name for the file server.")
	}
	if port == 0 {
		port = 21
		if protocol == "sftp" {
			port = 22
		}
	}
	auth := "password"
	if stringify(in["auth"]) == "key" {
		auth = "key"
	}
	return ServerSettings{Protocol: protocol, Host: host, Port: port, Username: username, Auth: auth}, nil
}

func friendlyNetError(err error, s ServerSettings) *FileError {
	var fe *FileError
	if errors.As(err, &fe) {
		return fe
	}
	msg := err.Error()
	l := strings.ToLower(msg)
	switch {
	case strings.Contains(l, "no such host") || strings.Contains(l, "server misbehaving"):
		return fileErr(fmt.Sprintf("Can't find a server called %q. Check the address.", s.Host), "unreachable")
	case strings.Contains(l, "connection refused"):
		return fileErr(fmt.Sprintf("%q didn't accept a connection on port %d. Check the port, and that it's an %s file server.", s.Host, s.Port, strings.ToUpper(s.Protocol)), "unreachable")
	case strings.Contains(l, "timeout") || strings.Contains(l, "timed out") || strings.Contains(l, "deadline exceeded"):
		return fileErr(fmt.Sprintf("%q didn't reply. Check the address and the port. A firewall or VPN can also block the connection.", s.Host), "unreachable")
	case strings.Contains(l, "unable to authenticate") || strings.Contains(l, "530") || strings.Contains(l, "login incorrect") || strings.Contains(l, "permission denied") || strings.Contains(l, "authentication"):
		return fileErr("The file server didn't accept that user name and password (or key).", "auth")
	case strings.Contains(l, "x509") || strings.Contains(l, "certificate"):
		return fileErr("The file server's security certificate isn't trusted, so the connection wasn't made.", "certificate")
	case strings.Contains(l, "file does not exist") || strings.Contains(l, "no such file") || strings.Contains(l, "550"):
		return fileErr("This folder or file doesn't exist on the file server.", "not_found")
	}
	return fileErr(fmt.Sprintf("The connection to the file server failed (%s).", msg), "unreachable")
}

// remote is one open connection to a file server.
type remote interface {
	list(dir string) ([]BrowseEntry, error)
	read(p string) ([]byte, error)
	home() (string, error)
	close()
	closed() bool
}

// ── SFTP: one SSH connection, many reads in parallel over it ──

type sftpRemote struct {
	conn   *ssh.Client
	client *sftp.Client
	s      ServerSettings
	mu     sync.Mutex
	dead   bool
}

var errHostKeyChanged = fileErr("This file server's identity has changed since you saved it, which can mean someone is intercepting the connection. Check with the server's owner, then remove and re-add the server.", "host_key_changed")

// A server usually has several host keys (Ed25519, ECDSA, RSA), and the key a client sees depends on
// which type it negotiates. A saved fingerprint may be for a different type than the one offered
// first (the earlier version of the toolkit preferred other types), so on a mismatch the other key
// types are tried one by one. Only an exact match with the saved fingerprint is accepted.
var hostKeyTypes = []string{
	ssh.KeyAlgoED25519, ssh.KeyAlgoECDSA256, ssh.KeyAlgoECDSA384, ssh.KeyAlgoECDSA521,
	ssh.KeyAlgoRSASHA512, ssh.KeyAlgoRSASHA256, ssh.KeyAlgoRSA,
}

func connectSFTP(s ServerSettings, creds ServerCredentials, expectedKey *string, onKey func(string)) (*sftpRemote, error) {
	r, err := dialSFTP(s, creds, expectedKey, onKey, nil)
	if err != errHostKeyChanged {
		return r, err
	}
	for _, t := range hostKeyTypes {
		if r, err := dialSFTP(s, creds, expectedKey, nil, []string{t}); err == nil {
			return r, nil
		} else if err != errHostKeyChanged && err != errNoSuchKeyType {
			var fe *FileError
			if errors.As(err, &fe) && fe.Code == "auth" {
				return nil, err
			}
		}
	}
	return nil, errHostKeyChanged
}

var errNoSuchKeyType = fileErr("The file server doesn't offer this key type.", "other")

func dialSFTP(s ServerSettings, creds ServerCredentials, expectedKey *string, onKey func(string), keyTypes []string) (*sftpRemote, error) {
	var auths []ssh.AuthMethod
	if s.Auth == "key" {
		var signer ssh.Signer
		var err error
		if creds.Passphrase != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase([]byte(creds.PrivateKey), []byte(creds.Passphrase))
		} else {
			signer, err = ssh.ParsePrivateKey([]byte(creds.PrivateKey))
		}
		if err != nil {
			return nil, fileErr("The private key can't be read. Check the key file and its passphrase.", "auth")
		}
		auths = append(auths, ssh.PublicKeys(signer))
	} else {
		pw := creds.Password
		auths = append(auths, ssh.Password(pw), ssh.KeyboardInteractive(func(_, _ string, questions []string, _ []bool) ([]string, error) {
			answers := make([]string, len(questions))
			for i := range answers {
				answers[i] = pw
			}
			return answers, nil
		}))
	}
	mismatch := false
	cfg := &ssh.ClientConfig{
		User:              s.Username,
		Auth:              auths,
		Timeout:           20 * time.Second,
		HostKeyAlgorithms: keyTypes,
		HostKeyCallback: func(_ string, _ net.Addr, key ssh.PublicKey) error {
			fp := ssh.FingerprintSHA256(key)
			if onKey != nil {
				onKey(fp)
			}
			if expectedKey != nil && *expectedKey != "" && fp != *expectedKey {
				mismatch = true
				return errHostKeyChanged
			}
			return nil
		},
	}
	conn, err := ssh.Dial("tcp", net.JoinHostPort(s.Host, strconv.Itoa(s.Port)), cfg)
	if err != nil {
		if mismatch {
			return nil, errHostKeyChanged
		}
		if keyTypes != nil && strings.Contains(err.Error(), "no common algorithm") {
			return nil, errNoSuchKeyType
		}
		return nil, friendlyNetError(err, s)
	}
	client, err := sftp.NewClient(conn)
	if err != nil {
		conn.Close()
		return nil, friendlyNetError(err, s)
	}
	r := &sftpRemote{conn: conn, client: client, s: s}
	// Keep the connection alive, and notice when it drops.
	go func() {
		for range time.Tick(15 * time.Second) {
			if r.closed() {
				return
			}
			if _, _, err := conn.SendRequest("keepalive@openssh.com", true, nil); err != nil {
				r.close()
				return
			}
		}
	}()
	return r, nil
}

func (r *sftpRemote) closed() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.dead
}

func (r *sftpRemote) close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.dead {
		r.dead = true
		r.client.Close()
		r.conn.Close()
	}
}

func timed[T any](d time.Duration, what string, fn func() (T, error)) (T, error) {
	type res struct {
		v   T
		err error
	}
	ch := make(chan res, 1)
	go func() {
		v, err := fn()
		ch <- res{v, err}
	}()
	select {
	case x := <-ch:
		return x.v, x.err
	case <-time.After(d):
		var zero T
		return zero, fmt.Errorf("%s timed out", what)
	}
}

func (r *sftpRemote) list(dir string) ([]BrowseEntry, error) {
	infos, err := timed(90*time.Second, "Listing the folder", func() ([]fsInfo, error) {
		list, err := r.client.ReadDir(dir)
		out := make([]fsInfo, 0, len(list))
		for _, i := range list {
			out = append(out, fsInfo{name: i.Name(), dir: i.IsDir(), size: i.Size()})
		}
		return out, err
	})
	if err != nil {
		return nil, friendlyNetError(err, r.s)
	}
	return toEntries(infos), nil
}

func (r *sftpRemote) read(p string) ([]byte, error) {
	b, err := timed(90*time.Second, "Downloading the file", func() ([]byte, error) {
		st, err := r.client.Stat(p)
		if err != nil {
			return nil, err
		}
		if st.Size() > maxUploadBytes {
			return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
		}
		f, err := r.client.Open(p)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		return io.ReadAll(io.LimitReader(f, maxUploadBytes+1))
	})
	if err != nil {
		return nil, friendlyNetError(err, r.s)
	}
	return b, nil
}

func (r *sftpRemote) home() (string, error) {
	p, err := timed(30*time.Second, "Finding the home folder", func() (string, error) { return r.client.RealPath(".") })
	if err != nil {
		return "", friendlyNetError(err, r.s)
	}
	return p, nil
}

// ── FTP/FTPS: a connection does one thing at a time, so keep a small pool ──

type ftpRemote struct {
	s     ServerSettings
	creds ServerCredentials
	pool  chan *ftp.ServerConn // idle connections
	slots chan struct{}        // limits how many connections exist
	mu    sync.Mutex
	all   []*ftp.ServerConn
	dead  bool
}

func connectFTP(s ServerSettings, creds ServerCredentials) (*ftpRemote, error) {
	const max = 3
	r := &ftpRemote{s: s, creds: creds, pool: make(chan *ftp.ServerConn, max), slots: make(chan struct{}, max)}
	// Connect once up front so bad credentials fail straight away.
	c, err := r.dial()
	if err != nil {
		return nil, err
	}
	r.slots <- struct{}{}
	r.pool <- c
	return r, nil
}

func (r *ftpRemote) dial() (*ftp.ServerConn, error) {
	opts := []ftp.DialOption{ftp.DialWithTimeout(60 * time.Second)}
	if r.s.Protocol == "ftps" {
		// Many FTPS servers require the data connection to resume the control connection's TLS
		// session ("425 TLS session resumption required"), so keep a session cache.
		opts = append(opts, ftp.DialWithExplicitTLS(&tls.Config{ServerName: r.s.Host, ClientSessionCache: tls.NewLRUClientSessionCache(16)}))
	}
	c, err := ftp.Dial(net.JoinHostPort(r.s.Host, strconv.Itoa(r.s.Port)), opts...)
	if err != nil {
		return nil, friendlyNetError(err, r.s)
	}
	if err := c.Login(r.s.Username, r.creds.Password); err != nil {
		_ = c.Quit()
		return nil, friendlyNetError(err, r.s)
	}
	r.mu.Lock()
	r.all = append(r.all, c)
	r.mu.Unlock()
	return c, nil
}

func (r *ftpRemote) acquire() (*ftp.ServerConn, error) {
	select {
	case c := <-r.pool:
		return c, nil
	default:
	}
	select {
	case r.slots <- struct{}{}:
		c, err := r.dial()
		if err != nil {
			<-r.slots
		}
		return c, err
	case c := <-r.pool:
		return c, nil
	}
}

func (r *ftpRemote) release(c *ftp.ServerConn, broken bool) {
	if broken {
		_ = c.Quit()
		<-r.slots
		return
	}
	r.pool <- c
}

func useFTP[T any](r *ftpRemote, fn func(c *ftp.ServerConn) (T, error)) (T, error) {
	var zero T
	c, err := r.acquire()
	if err != nil {
		return zero, err
	}
	v, err := fn(c)
	var fe *FileError
	broken := err != nil && !errors.As(err, &fe) && !strings.Contains(err.Error(), "550")
	r.release(c, broken)
	if err != nil {
		return zero, friendlyNetError(err, r.s)
	}
	return v, nil
}

func (r *ftpRemote) list(dir string) ([]BrowseEntry, error) {
	return useFTP(r, func(c *ftp.ServerConn) ([]BrowseEntry, error) {
		entries, err := c.List(dir)
		if err != nil {
			return nil, err
		}
		infos := []fsInfo{}
		for _, e := range entries {
			if e.Name == "." || e.Name == ".." {
				continue
			}
			infos = append(infos, fsInfo{name: e.Name, dir: e.Type == ftp.EntryTypeFolder, size: int64(e.Size)})
		}
		return toEntries(infos), nil
	})
}

func (r *ftpRemote) read(p string) ([]byte, error) {
	return useFTP(r, func(c *ftp.ServerConn) ([]byte, error) {
		if size, err := c.FileSize(p); err == nil && size > maxUploadBytes {
			return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
		}
		resp, err := c.Retr(p)
		if err != nil {
			return nil, err
		}
		defer resp.Close()
		b, err := io.ReadAll(io.LimitReader(resp, maxUploadBytes+1))
		if err != nil {
			return nil, err
		}
		if len(b) > maxUploadBytes {
			return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
		}
		return b, nil
	})
}

func (r *ftpRemote) home() (string, error) {
	return useFTP(r, func(c *ftp.ServerConn) (string, error) { return c.CurrentDir() })
}

func (r *ftpRemote) close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.dead = true
	for _, c := range r.all {
		_ = c.Quit()
	}
}

func (r *ftpRemote) closed() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.dead
}

type fsInfo struct {
	name string
	dir  bool
	size int64
}

func toEntries(infos []fsInfo) []BrowseEntry {
	out := []BrowseEntry{}
	for _, i := range infos {
		if strings.HasPrefix(i.name, ".") || isJunkName(i.name) {
			continue
		}
		e := BrowseEntry{Name: i.name, Type: entryType(i.name, i.dir)}
		if !i.dir {
			e.Size = ptr(i.size)
		}
		out = append(out, e)
	}
	return out
}

// testServer tries settings before they are saved, and returns the SFTP host key to remember.
func testServer(s ServerSettings, creds ServerCredentials) (*string, string, error) {
	var hostKey *string
	var r remote
	var err error
	switch s.Protocol {
	case "sftp":
		r, err = connectSFTP(s, creds, nil, func(fp string) { hostKey = ptr(fp) })
	case sharefileProtocol:
		r, err = connectShareFile("test", s, creds)
	default:
		r, err = connectFTP(s, creds)
	}
	if err != nil {
		return nil, "", err
	}
	defer r.close()
	home, err := r.home()
	if err != nil {
		return nil, "", err
	}
	try := home
	if s.Protocol == sharefileProtocol {
		try = "/" + sharefileRoots[0].name // the top level is the toolkit's own; this asks ShareFile
	}
	if _, err := r.list(try); err != nil {
		return nil, "", err
	}
	return hostKey, home, nil
}

// ── Open connections, shared by browsing, listing and uploads ──

type liveRemote struct {
	r        remote
	lastUsed time.Time
}

var (
	liveMu      sync.Mutex
	liveRemotes = map[string]*liveRemote{}
	dialLocks   sync.Map // serverID → *sync.Mutex, so only one connection is made at a time
)

func remoteFor(serverID string) (remote, error) {
	lock, _ := dialLocks.LoadOrStore(serverID, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	defer lock.(*sync.Mutex).Unlock()
	liveMu.Lock()
	if hit, ok := liveRemotes[serverID]; ok && !hit.r.closed() {
		hit.lastUsed = time.Now()
		liveMu.Unlock()
		return hit.r, nil
	}
	delete(liveRemotes, serverID)
	liveMu.Unlock()
	server := getServer(serverID)
	if server == nil {
		return nil, fileErr("This file server is no longer saved. Add it again.", "missing_secret")
	}
	creds, err := credentialsFor(serverID)
	if err != nil {
		return nil, err
	}
	s := ServerSettings{Protocol: server.Protocol, Host: server.Host, Port: server.Port, Username: server.Username, Auth: server.Auth}
	var r remote
	switch s.Protocol {
	case "sftp":
		r, err = connectSFTP(s, creds, server.HostKey, nil)
	case sharefileProtocol:
		r, err = connectShareFile(serverID, s, creds)
	default:
		r, err = connectFTP(s, creds)
	}
	if err != nil {
		return nil, err
	}
	liveMu.Lock()
	liveRemotes[serverID] = &liveRemote{r: r, lastUsed: time.Now()}
	liveMu.Unlock()
	return r, nil
}

func closeRemote(serverID string) {
	liveMu.Lock()
	hit, ok := liveRemotes[serverID]
	delete(liveRemotes, serverID)
	liveMu.Unlock()
	if ok {
		hit.r.close()
	}
}

// withRemote runs one operation, reconnecting once if the connection dropped.
func withRemote[T any](serverID string, fn func(r remote) (T, error)) (T, error) {
	var zero T
	r, err := remoteFor(serverID)
	if err == nil {
		var v T
		if v, err = fn(r); err == nil {
			return v, nil
		}
	}
	// Problems that a new connection cannot fix.
	var fe *FileError
	if errors.As(err, &fe) && (fe.Code == "not_found" || fe.Code == "too_large" || fe.Code == "host_key_changed" || fe.Code == "auth" || fe.Code == "missing_secret" || fe.Code == "denied") {
		return zero, err
	}
	closeRemote(serverID)
	time.Sleep(1500 * time.Millisecond)
	r, err = remoteFor(serverID)
	if err != nil {
		return zero, err
	}
	return fn(r)
}

func browseServer(serverID, dir string) (*BrowseResult, error) {
	return withRemote(serverID, func(r remote) (*BrowseResult, error) {
		d := strings.TrimSpace(dir)
		if d == "" {
			h, err := r.home()
			if err != nil {
				return nil, err
			}
			d = h
		} else {
			d = path.Clean(d)
		}
		entries, err := r.list(d)
		if err != nil {
			return nil, err
		}
		sortEntries(entries)
		var parent *string
		if p := path.Dir(d); p != d {
			parent = &p
		}
		return &BrowseResult{Dir: d, Parent: parent, Entries: entries}, nil
	})
}

func scanServer(serverID, root string, progress func(int)) ([]FileRef, bool, error) {
	base := path.Clean("/" + strings.TrimPrefix(root, "/"))
	if root == "" {
		base = "/"
	}
	files := []FileRef{}
	truncated := false
	var walk func(dir string, depth int) error
	walk = func(dir string, depth int) error {
		if truncated || depth > 25 {
			return nil
		}
		entries, err := withRemote(serverID, func(r remote) ([]BrowseEntry, error) { return r.list(dir) })
		if err != nil {
			return err
		}
		for _, e := range entries {
			if e.Type == "dir" {
				continue
			}
			if len(files) >= maxScanFiles {
				truncated = true
				return nil
			}
			full := path.Join(dir, e.Name)
			rel := strings.TrimPrefix(strings.TrimPrefix(full, base), "/")
			files = append(files, FileRef{Path: rel, Name: e.Name, Size: e.Size})
		}
		progress(len(files))
		for _, e := range entries {
			if e.Type == "dir" {
				if err := walk(path.Join(dir, e.Name), depth+1); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if err := walk(base, 0); err != nil {
		return nil, false, err
	}
	return files, truncated, nil
}

func readServer(serverID, root, p string) ([]byte, error) {
	base := path.Clean("/" + strings.TrimPrefix(root, "/"))
	if root == "" {
		base = "/"
	}
	full := path.Clean(path.Join(base, p))
	prefix := base + "/"
	if base == "/" {
		prefix = "/"
	}
	if !strings.HasPrefix(full, prefix) {
		return nil, fileErr("This file isn't in the selected folder.")
	}
	return withRemote(serverID, func(r remote) ([]byte, error) { return r.read(full) })
}

// closeIdleRemotes drops connections nobody has used for a few minutes.
func closeIdleRemotes() {
	for range time.Tick(time.Minute) {
		liveMu.Lock()
		var idle []string
		for id, c := range liveRemotes {
			if time.Since(c.lastUsed) > 5*time.Minute {
				idle = append(idle, id)
			}
		}
		liveMu.Unlock()
		for _, id := range idle {
			closeRemote(id)
		}
	}
}
