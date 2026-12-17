package main

// ShareFile (Progress Software): a file server reached through ShareFile's web API instead of SFTP or FTP.
// It's a saved file server like the others, so browsing, the Save to step and download jobs work
// through the same remote and writer interfaces.
//
// Written from ShareFile's documentation (api.sharefile.com, read 17 Dec 2026) before anyone could try
// it on a real account, so it's shown only when APRICOT_TOOLKIT_SHAREFILE=1. What the documentation
// doesn't settle is marked "Not verified". Check those first on a real account.
//
// - Sign-in: the OAuth2 password grant with the user's own API key (client ID and secret from
//   api.sharefile.com/apikeys). ShareFile recommends a browser sign-in for production; that needs a
//   registered HTTPS redirect, and whether a local address is accepted isn't documented. Not verified:
//   whether the password grant works for accounts that sign in through single sign-on.
// - Paths: ShareFile finds items by ID, so the toolkit shows two top folders ("Personal Folders" is
//   Items(home), "Shared Folders" is Items(allshared)) and walks down by listing each folder's
//   children, remembering what it saw.
// - Saving: a file is kept in a temporary file on this computer until it's complete, then sent in one
//   upload (Upload2, method "standard", raw body) under its final name with the date it was added to
//   Apricot. Apricot's files are at most 10 MB, so one upload per file is enough. Notifications are
//   off, so a job doesn't email anyone for each file.
// - The toolkit never deletes anything in ShareFile.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const sharefileProtocol = "sharefile"

// sharefileEnabled hides ShareFile until it has worked once on a real account.
func sharefileEnabled() bool { return os.Getenv("APRICOT_TOOLKIT_SHAREFILE") == "1" }

// Addresses. Variables so tests can point them at a fake ShareFile; APRICOT_SHAREFILE_BASE does the
// same for a whole test run of the toolkit (like APRICOT_API_BASE for Apricot).
var (
	// The password grant's token address is on the account's web address (company.sharefile.com).
	sharefileTokenURL = func(host string) string {
		if b := os.Getenv("APRICOT_SHAREFILE_BASE"); b != "" {
			return b + "/oauth/token"
		}
		return "https://" + host + "/oauth/token"
	}
	// API calls go to https://{subdomain}.{apicp}/sf/v3. Not verified: the quick start says
	// {subdomain}.sf-api.com, the OAuth page says {subdomain}.{apicp}; they agree if apicp is sf-api.com.
	sharefileAPIBase = func(subdomain, apicp string) string {
		if b := os.Getenv("APRICOT_SHAREFILE_BASE"); b != "" {
			return b + "/sf/v3"
		}
		if apicp == "" {
			apicp = "sf-api.com"
		}
		return "https://" + subdomain + "." + apicp + "/sf/v3"
	}
)

// The two folders at the top, and the ShareFile item IDs they stand for.
var sharefileRoots = []struct{ name, id string }{
	{"Personal Folders", "home"},
	{"Shared Folders", "allshared"},
}

var reShareFileHost = regexp.MustCompile(`^[a-z0-9-]+(\.[a-z0-9-]+)+$`)

// sharefileHost turns what people paste ("acme", "acme.sharefile.com", "https://acme.sharefile.com/home")
// into the account's web address.
func sharefileHost(in string) (string, error) {
	h := strings.ToLower(strings.TrimSpace(in))
	h = strings.TrimPrefix(strings.TrimPrefix(h, "https://"), "http://")
	if i := strings.IndexAny(h, "/?#"); i >= 0 {
		h = h[:i]
	}
	if h != "" && !strings.Contains(h, ".") {
		h += ".sharefile.com"
	}
	if !reShareFileHost.MatchString(h) {
		return "", fileErr("Enter your ShareFile address, for example yourcompany.sharefile.com.")
	}
	return h, nil
}

// ── Connecting ──

type sharefileRemote struct {
	serverID string
	s        ServerSettings
	hc       *http.Client
	base     string
	token    string

	mu   sync.Mutex
	dead bool
}

type sfItem struct {
	id     string
	name   string
	folder bool
	size   int64
}

type sfFolder struct {
	items map[string]sfItem // by lower-case name
	at    time.Time
	added map[string]time.Time // what the toolkit made here, and when
}

// A folder's listing is reused for a while: a job looks up every file before saving it. It's kept by
// server, not by connection, so a new connection after the sign-in runs out still has it.
const sfListingAge = 10 * time.Minute

var (
	sfFoldersMu sync.Mutex
	sfFolders   = map[string]*sfFolder{} // by server ID and item ID
	sfMkLocks   sync.Map                 // server ID → *sync.Mutex: one folder made at a time
)

func (r *sharefileRemote) folderKey(id string) string { return r.serverID + "\x00" + id }

func connectShareFile(serverID string, s ServerSettings, creds ServerCredentials) (*sharefileRemote, error) {
	if creds.ClientID == "" || creds.ClientSecret == "" {
		return nil, fileErr("Enter the client ID and client secret of your ShareFile API key.", "auth")
	}
	hc := &http.Client{Timeout: 2 * time.Minute}
	form := url.Values{
		"grant_type":    {"password"},
		"client_id":     {creds.ClientID},
		"client_secret": {creds.ClientSecret},
		"username":      {s.Username},
		"password":      {creds.Password},
	}
	resp, err := hc.PostForm(sharefileTokenURL(s.Host), form)
	if err != nil {
		return nil, sharefileNetError(err, s.Host)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var tok struct {
		AccessToken string `json:"access_token"`
		Subdomain   string `json:"subdomain"`
		APICP       string `json:"apicp"`
		Error       string `json:"error"`
		Description string `json:"error_description"`
	}
	_ = json.Unmarshal(body, &tok)
	if resp.StatusCode == 400 || resp.StatusCode == 401 || resp.StatusCode == 403 {
		msg := "ShareFile didn't accept the sign-in. Check your email address and password, and the client ID and secret."
		if tok.Description != "" {
			msg += fmt.Sprintf(" (ShareFile says: %s)", strings.TrimSuffix(tok.Description, "."))
		}
		return nil, fileErr(msg, "auth")
	}
	if resp.StatusCode == 404 {
		return nil, fileErr(fmt.Sprintf("There's no ShareFile account at %s. Check the address.", s.Host), "unreachable")
	}
	if resp.StatusCode >= 300 || tok.AccessToken == "" {
		return nil, fileErr(fmt.Sprintf("ShareFile's sign-in didn't work (%s).", shortStatus(resp.StatusCode, body)), "unreachable")
	}
	sub := tok.Subdomain
	if sub == "" {
		sub, _, _ = strings.Cut(s.Host, ".")
	}
	return &sharefileRemote{serverID: serverID, s: s, hc: hc, base: sharefileAPIBase(sub, tok.APICP),
		token: tok.AccessToken}, nil
}

func sharefileNetError(err error, host string) *FileError {
	l := strings.ToLower(err.Error())
	switch {
	case strings.Contains(l, "no such host") || strings.Contains(l, "server misbehaving"):
		return fileErr(fmt.Sprintf("Can't find %s. Check the ShareFile address.", host), "unreachable")
	case strings.Contains(l, "timeout") || strings.Contains(l, "deadline exceeded"):
		return fileErr("ShareFile didn't reply in time. Check your internet connection and try again.", "unreachable")
	}
	return fileErr(fmt.Sprintf("The connection to ShareFile failed (%s).", err.Error()), "unreachable")
}

func shortStatus(status int, body []byte) string {
	s := strings.TrimSpace(string(body))
	if len(s) > 200 {
		s = s[:200] + "…"
	}
	if s == "" {
		return fmt.Sprintf("status %d", status)
	}
	return fmt.Sprintf("status %d: %s", status, s)
}

func (r *sharefileRemote) closed() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.dead
}

func (r *sharefileRemote) close() {
	r.mu.Lock()
	r.dead = true
	r.mu.Unlock()
}

// ── Calls ──

// call sends one API request and reads a JSON answer into out (when out isn't nil). Busy answers
// (429, 502, 503, 504) wait and try again: the docs say heavy use "will be curtailed" but give no limits.
func (r *sharefileRemote) call(method, rawURL string, in any, out any) error {
	u := rawURL
	if !strings.HasPrefix(u, "http") {
		u = r.base + "/" + rawURL
	}
	var payload []byte
	if in != nil {
		payload, _ = json.Marshal(in)
	}
	for attempt := 0; ; attempt++ {
		var body io.Reader
		if payload != nil {
			body = bytes.NewReader(payload)
		}
		req, err := http.NewRequest(method, u, body)
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+r.token)
		req.Header.Set("Accept", "application/json")
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := r.hc.Do(req)
		if err != nil {
			return sharefileNetError(err, r.s.Host)
		}
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
		resp.Body.Close()
		if busy(resp.StatusCode) && attempt < 5 {
			time.Sleep(retryWait(resp, attempt))
			continue
		}
		if err := r.statusError(resp.StatusCode, b); err != nil {
			return err
		}
		if out != nil {
			if err := json.Unmarshal(b, out); err != nil {
				return fmt.Errorf("ShareFile sent an answer the toolkit can't read: %w", err)
			}
		}
		return nil
	}
}

func busy(status int) bool {
	return status == 429 || status == 502 || status == 503 || status == 504
}

func retryWait(resp *http.Response, attempt int) time.Duration {
	if s, err := strconv.Atoi(resp.Header.Get("Retry-After")); err == nil && s > 0 && s <= 120 {
		return time.Duration(s) * time.Second
	}
	return min(time.Duration(1<<attempt)*time.Second, 30*time.Second)
}

func (r *sharefileRemote) statusError(status int, body []byte) error {
	if status < 300 {
		return nil
	}
	// ShareFile's errors: {"code": "...", "message": {"lang": "en-US", "value": "..."}}.
	var e struct {
		Message struct {
			Value string `json:"value"`
		} `json:"message"`
	}
	_ = json.Unmarshal(body, &e)
	detail := strings.TrimSuffix(e.Message.Value, ".")
	if detail == "" {
		detail = shortStatus(status, body)
	}
	switch {
	case status == 401:
		// The sign-in ran out. Not an "auth" error: withRemote signs in again and tries once more.
		r.close()
		return fileErr("ShareFile signed the toolkit out.", "expired")
	case status == 403:
		return fileErr(fmt.Sprintf("ShareFile doesn't allow this account to do that here (%s).", detail), "denied")
	case status == 404:
		return fileErr("This folder or file doesn't exist in ShareFile.", "not_found")
	}
	return fileErr(fmt.Sprintf("ShareFile refused the request (%s).", detail), "sharefile")
}

// item is one entry of a ShareFile folder, as the API sends it.
type sfAPIItem struct {
	ID        string          `json:"Id"`
	Name      string          `json:"Name"`
	FileName  string          `json:"FileName"`
	Size      int64           `json:"FileSizeBytes"`
	Type      string          `json:"odata.type"`
	FileCount json.RawMessage `json:"FileCount"`
}

func (a sfAPIItem) item() (sfItem, bool) {
	name := a.Name
	if name == "" {
		name = a.FileName
	}
	switch {
	case strings.HasSuffix(a.Type, ".Folder"):
		return sfItem{id: a.ID, name: name, folder: true}, true
	case strings.HasSuffix(a.Type, ".File"):
		return sfItem{id: a.ID, name: name, size: a.Size}, true
	case a.Type == "" && a.FileCount != nil: // without type information, only folders count files
		return sfItem{id: a.ID, name: name, folder: true}, true
	case a.Type == "":
		return sfItem{id: a.ID, name: name, size: a.Size}, true
	}
	return sfItem{}, false // links, notes and other kinds of items
}

// children lists a folder, from what the toolkit saw recently unless fresh is true.
func (r *sharefileRemote) children(folderID string, fresh bool) (map[string]sfItem, error) {
	key := r.folderKey(folderID)
	sfFoldersMu.Lock()
	if f, ok := sfFolders[key]; ok && !fresh && time.Since(f.at) < sfListingAge {
		items := maps.Clone(f.items)
		sfFoldersMu.Unlock()
		return items, nil
	}
	sfFoldersMu.Unlock()
	started := time.Now()
	items := map[string]sfItem{}
	next := fmt.Sprintf("Items(%s)/Children?includeDeleted=false", url.PathEscape(folderID))
	for pages := 0; next != "" && pages < 1000; pages++ {
		var page struct {
			Value    []sfAPIItem `json:"value"`
			NextLink string      `json:"odata.nextLink"`
		}
		if err := r.call("GET", next, nil, &page); err != nil {
			return nil, err
		}
		for _, a := range page.Value {
			if it, ok := a.item(); ok && it.name != "" {
				items[strings.ToLower(it.name)] = it
			}
		}
		next = page.NextLink
	}
	sfFoldersMu.Lock()
	defer sfFoldersMu.Unlock()
	f := &sfFolder{items: items, at: time.Now(), added: map[string]time.Time{}}
	if old, ok := sfFolders[key]; ok {
		// Made while this listing was on its way: the listing may not have it yet.
		for name, at := range old.added {
			if !at.Before(started) {
				if it, ok := old.items[name]; ok {
					f.items[name] = it
					f.added[name] = at
				}
			}
		}
	}
	sfFolders[key] = f
	return maps.Clone(f.items), nil
}

// remember adds an item the toolkit just made to its parent's listing.
func (r *sharefileRemote) remember(parentID string, it sfItem) {
	sfFoldersMu.Lock()
	defer sfFoldersMu.Unlock()
	f, ok := sfFolders[r.folderKey(parentID)]
	if !ok {
		return // listed fresh when next needed
	}
	name := strings.ToLower(it.name)
	f.items[name] = it
	f.added[name] = time.Now()
}

// forgetFolders drops what the toolkit remembers of a server's folders.
func forgetShareFileFolders(serverID string) {
	sfFoldersMu.Lock()
	defer sfFoldersMu.Unlock()
	for k := range sfFolders {
		if strings.HasPrefix(k, serverID+"\x00") {
			delete(sfFolders, k)
		}
	}
}

// splitPath turns "/Personal Folders/a/b" into the root's ID and the names under it. "/" has no root.
func splitPath(p string) (rootID string, names []string, err error) {
	clean := path.Clean("/" + p)
	if clean == "/" {
		return "", nil, nil
	}
	parts := strings.Split(strings.TrimPrefix(clean, "/"), "/")
	for _, root := range sharefileRoots {
		if strings.EqualFold(parts[0], root.name) {
			return root.id, parts[1:], nil
		}
	}
	return "", nil, fileErr("This folder doesn't exist in ShareFile.", "not_found")
}

// resolve finds the item at a path. found is false when something on the way doesn't exist.
func (r *sharefileRemote) resolve(p string) (it sfItem, found bool, err error) {
	rootID, names, err := splitPath(p)
	if err != nil {
		var fe *FileError
		if errors.As(err, &fe) && fe.Code == "not_found" {
			return sfItem{}, false, nil
		}
		return sfItem{}, false, err
	}
	if rootID == "" {
		return sfItem{name: "/", folder: true}, true, nil
	}
	cur := sfItem{id: rootID, folder: true}
	for _, name := range names {
		if !cur.folder {
			return sfItem{}, false, nil
		}
		kids, err := r.children(cur.id, false)
		if err != nil {
			return sfItem{}, false, err
		}
		next, ok := kids[strings.ToLower(name)]
		if !ok {
			return sfItem{}, false, nil
		}
		cur = next
	}
	return cur, true, nil
}

// ── remote: browsing and reading ──

func (r *sharefileRemote) home() (string, error) { return "/", nil }

func (r *sharefileRemote) list(dir string) ([]BrowseEntry, error) {
	rootID, _, err := splitPath(dir)
	if err != nil {
		return nil, err
	}
	if rootID == "" {
		out := []BrowseEntry{}
		for _, root := range sharefileRoots {
			out = append(out, BrowseEntry{Name: root.name, Type: "dir"})
		}
		return out, nil
	}
	it, found, err := r.resolve(dir)
	if err != nil {
		return nil, err
	}
	if !found || !it.folder {
		return nil, fileErr("This folder doesn't exist in ShareFile.", "not_found")
	}
	kids, err := r.children(it.id, true)
	if err != nil {
		return nil, err
	}
	infos := make([]fsInfo, 0, len(kids))
	for _, k := range kids {
		infos = append(infos, fsInfo{name: k.name, dir: k.folder, size: k.size})
	}
	return toEntries(infos), nil
}

// read downloads a file: Items(id)/Download answers with a redirect to the file, which Go follows.
func (r *sharefileRemote) read(p string) ([]byte, error) {
	it, found, err := r.resolve(p)
	if err == nil && found && it.id == "" {
		// A file the toolkit sent: ShareFile's upload answer has no ID, so list its folder again.
		if parent, ok, perr := r.resolve(path.Dir(p)); perr == nil && ok && parent.id != "" {
			if _, err = r.children(parent.id, true); err == nil {
				it, found, err = r.resolve(p)
			}
		}
	}
	if err != nil {
		return nil, err
	}
	if !found || it.folder {
		return nil, fileErr("This file doesn't exist in ShareFile.", "not_found")
	}
	if it.size > maxUploadBytes {
		return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
	}
	req, err := http.NewRequest("GET", fmt.Sprintf("%s/Items(%s)/Download?includeallversions=false", r.base, url.PathEscape(it.id)), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+r.token)
	resp, err := r.hc.Do(req)
	if err != nil {
		return nil, sharefileNetError(err, r.s.Host)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
		return nil, r.statusError(resp.StatusCode, b)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, maxUploadBytes+1))
	if err != nil {
		return nil, sharefileNetError(err, r.s.Host)
	}
	if int64(len(b)) > maxUploadBytes {
		return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
	}
	return b, nil
}

// ── writer: saving ──

func (r *sharefileRemote) mkdirAll(dir string) error {
	lock, _ := sfMkLocks.LoadOrStore(r.serverID, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	defer lock.(*sync.Mutex).Unlock()
	rootID, names, err := splitPath(dir)
	if err != nil {
		return err
	}
	if rootID == "" {
		if len(names) == 0 {
			return nil
		}
		return fileErr("Select a folder inside Personal Folders or Shared Folders.")
	}
	parent := rootID
	for _, name := range names {
		kids, err := r.children(parent, false)
		if err != nil {
			return err
		}
		if it, ok := kids[strings.ToLower(name)]; ok {
			if !it.folder {
				return fileErr(fmt.Sprintf("There's a file called %q where the toolkit needs a folder.", name))
			}
			parent = it.id
			continue
		}
		var made sfAPIItem
		err = r.call("POST", fmt.Sprintf("Items(%s)/Folder?overwrite=false&passthrough=false", url.PathEscape(parent)),
			map[string]string{"Name": name}, &made)
		if err != nil {
			// Not verified: which error says "already there". Look again before giving up.
			kids, lerr := r.children(parent, true)
			if lerr == nil {
				if it, ok := kids[strings.ToLower(name)]; ok && it.folder {
					parent = it.id
					continue
				}
			}
			return err
		}
		if made.ID == "" {
			return fileErr("ShareFile made a folder but didn't say which.", "sharefile")
		}
		r.remember(parent, sfItem{id: made.ID, name: name, folder: true})
		sfFoldersMu.Lock()
		sfFolders[r.folderKey(made.ID)] = &sfFolder{items: map[string]sfItem{}, at: time.Now(), added: map[string]time.Time{}}
		sfFoldersMu.Unlock()
		parent = made.ID
	}
	return nil
}

// Files on their way to ShareFile, by server and path. Kept apart from the connection, so a new
// connection after a dropped one still finds them.
type sfStage struct {
	file string
	size int64
	at   time.Time // the date to give the file
}

var (
	sfStagedMu sync.Mutex
	sfStaged   = map[string]*sfStage{}
)

func sfStageDir() string { return filepath.Join(dataDir(), "sharefile-staging") }

// cleanShareFileStaging removes files left from an earlier session.
func cleanShareFileStaging() { _ = os.RemoveAll(sfStageDir()) }

func (r *sharefileRemote) stageKey(p string) string { return r.serverID + "\x00" + path.Clean(p) }

func (r *sharefileRemote) staged(p string) *sfStage {
	sfStagedMu.Lock()
	defer sfStagedMu.Unlock()
	return sfStaged[r.stageKey(p)]
}

func (r *sharefileRemote) unstage(p string) {
	sfStagedMu.Lock()
	st := sfStaged[r.stageKey(p)]
	delete(sfStaged, r.stageKey(p))
	sfStagedMu.Unlock()
	if st != nil {
		_ = os.Remove(st.file)
	}
}

// writeFile keeps the file on this computer until rename sends it. A path without ".part" is sent at once.
func (r *sharefileRemote) writeFile(p string, src io.Reader) (int64, error) {
	if err := os.MkdirAll(sfStageDir(), 0o700); err != nil {
		return 0, err
	}
	f, err := os.CreateTemp(sfStageDir(), "file-*")
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(f, src)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		_ = os.Remove(f.Name())
		return n, err
	}
	r.unstage(p)
	sfStagedMu.Lock()
	sfStaged[r.stageKey(p)] = &sfStage{file: f.Name(), size: n}
	sfStagedMu.Unlock()
	if !strings.HasSuffix(p, ".part") {
		if err := r.rename(p, p); err != nil {
			r.unstage(p)
			return n, err
		}
	}
	return n, nil
}

// rename sends a file kept by writeFile to ShareFile under its final name.
func (r *sharefileRemote) rename(from, to string) error {
	st := r.staged(from)
	if st == nil {
		return fileErr("The toolkit can't rename files in ShareFile.")
	}
	parent, found, err := r.resolve(path.Dir(to))
	if err != nil {
		return err
	}
	if !found || !parent.folder || parent.id == "" {
		return fileErr("The folder for this file doesn't exist in ShareFile.", "not_found")
	}
	name := path.Base(to)
	spec := map[string]any{
		"Method":    "standard",
		"Raw":       true,
		"FileName":  name,
		"FileSize":  st.size,
		"Overwrite": true,
		"Notify":    false,
	}
	if !st.at.IsZero() {
		at := st.at.UTC().Format("2006-01-02T15:04:05Z")
		spec["ClientCreatedDate"], spec["ClientModifiedDate"] = at, at // Not verified: that ShareFile shows these
	}
	var up struct {
		ChunkURI string `json:"ChunkUri"`
	}
	if err := r.call("POST", fmt.Sprintf("Items(%s)/Upload2", url.PathEscape(parent.id)), spec, &up); err != nil {
		return err
	}
	if up.ChunkURI == "" {
		return fileErr("ShareFile didn't say where to send the file.", "sharefile")
	}
	if err := r.sendChunk(up.ChunkURI, st); err != nil {
		return err
	}
	r.remember(parent.id, sfItem{name: name, size: st.size})
	r.unstage(from)
	return nil
}

// sendChunk sends a whole file to the upload address ShareFile gave. The address carries its own
// permission, so no sign-in header goes with it.
func (r *sharefileRemote) sendChunk(chunkURI string, st *sfStage) error {
	f, err := os.Open(st.file)
	if err != nil {
		return err
	}
	defer f.Close()
	req, err := http.NewRequest("POST", chunkURI, f)
	if err != nil {
		return err
	}
	req.ContentLength = st.size
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := r.hc.Do(req)
	if err != nil {
		return sharefileNetError(err, r.s.Host)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
	// Success is 200 with "OK" or nothing; a failure can also be 200 with "ERROR:<message>".
	if text := strings.TrimSpace(string(b)); strings.HasPrefix(strings.ToUpper(text), "ERROR") {
		return fileErr(fmt.Sprintf("ShareFile didn't accept the file (%s).", strings.TrimSpace(text[min(len(text), 6):])), "sharefile")
	}
	return r.statusError(resp.StatusCode, b)
}

func (r *sharefileRemote) size(p string) (int64, bool, error) {
	if st := r.staged(p); st != nil {
		return st.size, true, nil
	}
	it, found, err := r.resolve(p)
	if err != nil || !found {
		return 0, false, err
	}
	return it.size, true, nil
}

// remove only drops files still on their way. The toolkit never deletes anything in ShareFile.
func (r *sharefileRemote) remove(p string) error {
	r.unstage(p)
	return nil
}

// setTime gives a file on its way the date to send with it. A file already in ShareFile keeps its date.
func (r *sharefileRemote) setTime(p string, t time.Time) error {
	sfStagedMu.Lock()
	defer sfStagedMu.Unlock()
	if st := sfStaged[r.stageKey(p)]; st != nil {
		st.at = t
	}
	return nil
}

// canWrite stands in for the test file: a test upload would stay in the folder's history and recycle
// bin. The top folders can't take files; a folder without permission shows on the job's first file.
func (r *sharefileRemote) canWrite(dir string) error {
	rootID, names, err := splitPath(dir)
	if err != nil {
		return err
	}
	if rootID == "" || (rootID == "allshared" && len(names) == 0) {
		return fileErr("Select a folder inside Personal Folders or Shared Folders.")
	}
	it, found, err := r.resolve(dir)
	if err != nil {
		return err
	}
	if !found || !it.folder {
		return fileErr("This folder doesn't exist in ShareFile any more. Select another folder.")
	}
	return nil
}
