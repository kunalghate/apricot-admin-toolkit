package main

// A fake ShareFile, built from ShareFile's documentation like files_sharefile.go. It can only show that
// the toolkit does what the documentation describes; a real account may differ.

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/zalando/go-keyring"
)

type fakeSFItem struct {
	id, name, parent string
	folder           bool
	data             []byte
}

type fakeShareFile struct {
	mu        sync.Mutex
	url       string
	items     map[string]*fakeSFItem
	n         int
	tokens    map[string]bool
	signIns   int
	calls     int
	expireAt  int // after this many API calls, the sign-in runs out (0: never)
	busyOnce  bool
	specs     []map[string]any
	pending   map[string]map[string]any // upload ID → its Upload2 request
	authHdrOK bool                      // no sign-in header went to an upload address
}

var reSFItems = regexp.MustCompile(`^/sf/v3/Items\(([^)]+)\)/(Children|Folder|Upload2|Download)$`)

func newFakeShareFile(t *testing.T) *fakeShareFile {
	f := &fakeShareFile{items: map[string]*fakeSFItem{}, tokens: map[string]bool{}, pending: map[string]map[string]any{}, authHdrOK: true}
	f.items["home"] = &fakeSFItem{id: "home", name: "Personal Folders", folder: true}
	f.items["allshared"] = &fakeSFItem{id: "allshared", name: "Shared Folders", folder: true}
	srv := httptest.NewServer(http.HandlerFunc(f.handler))
	t.Cleanup(srv.Close)
	f.url = srv.URL
	oldToken, oldBase := sharefileTokenURL, sharefileAPIBase
	sharefileTokenURL = func(host string) string { return srv.URL + "/oauth/token?host=" + host }
	sharefileAPIBase = func(sub, apicp string) string { return srv.URL + "/sf/v3" }
	t.Cleanup(func() { sharefileTokenURL, sharefileAPIBase = oldToken, oldBase })
	return f
}

func (f *fakeShareFile) add(parent, name string, folder bool, data []byte) *fakeSFItem {
	f.n++
	it := &fakeSFItem{id: fmt.Sprintf("fi%04d-0000-0000-0000-000000000000", f.n), name: name, parent: parent, folder: folder, data: data}
	f.items[it.id] = it
	return it
}

func (f *fakeShareFile) child(parent, name string) *fakeSFItem {
	for _, it := range f.items {
		if it.parent == parent && strings.EqualFold(it.name, name) {
			return it
		}
	}
	return nil
}

// at finds an item by a path under Personal Folders, such as "Exports/a.pdf".
func (f *fakeShareFile) at(p string) *fakeSFItem {
	f.mu.Lock()
	defer f.mu.Unlock()
	cur := f.items["home"]
	for _, name := range strings.Split(p, "/") {
		if cur = f.child(cur.id, name); cur == nil {
			return nil
		}
	}
	return cur
}

// files lists every file under a folder, by path.
func (f *fakeShareFile) files(folderID, prefix string) map[string]string {
	out := map[string]string{}
	for _, it := range f.items {
		if it.parent != folderID {
			continue
		}
		if it.folder {
			for k, v := range f.files(it.id, prefix+it.name+"/") {
				out[k] = v
			}
		} else {
			out[prefix+it.name] = string(it.data)
		}
	}
	return out
}

func (f *fakeShareFile) handler(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	reply := func(status int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(v)
	}
	oerr := func(status int, msg string) {
		reply(status, map[string]any{"code": "Error", "message": map[string]string{"lang": "en-US", "value": msg}})
	}

	if r.URL.Path == "/oauth/token" {
		_ = r.ParseForm()
		if r.Form.Get("grant_type") != "password" || r.Form.Get("client_id") != "cid" || r.Form.Get("client_secret") != "csecret" ||
			r.Form.Get("username") != "kim@example.org" || r.Form.Get("password") != "pw" {
			reply(400, map[string]string{"error": "invalid_grant", "error_description": "The username or password is incorrect."})
			return
		}
		f.signIns++
		tok := fmt.Sprintf("token-%d", f.signIns)
		f.tokens[tok] = true
		reply(200, map[string]any{"access_token": tok, "refresh_token": "r", "token_type": "bearer",
			"subdomain": "acme", "apicp": "sf-api.com", "appcp": "sharefile.com", "expires_in": 28800})
		return
	}
	if strings.HasPrefix(r.URL.Path, "/upload/") {
		if r.Header.Get("Authorization") != "" {
			f.authHdrOK = false
		}
		spec := f.pending[strings.TrimPrefix(r.URL.Path, "/upload/")]
		if spec == nil {
			_, _ = w.Write([]byte("ERROR: no such upload"))
			return
		}
		body, _ := io.ReadAll(r.Body)
		parent, name := spec["_parent"].(string), spec["FileName"].(string)
		if old := f.child(parent, name); old != nil {
			old.data = body
		} else {
			f.add(parent, name, false, body)
		}
		_, _ = w.Write([]byte("OK"))
		return
	}
	if strings.HasPrefix(r.URL.Path, "/dl/") {
		_, _ = w.Write(f.items[strings.TrimPrefix(r.URL.Path, "/dl/")].data)
		return
	}

	tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	f.calls++
	if f.expireAt > 0 && f.calls == f.expireAt {
		f.tokens = map[string]bool{}
	}
	if !f.tokens[tok] {
		oerr(401, "Unauthorized")
		return
	}
	m := reSFItems.FindStringSubmatch(r.URL.Path)
	if m == nil {
		oerr(404, "no route "+r.URL.Path)
		return
	}
	id, what := m[1], m[2]
	parent := f.items[id]
	if parent == nil {
		oerr(404, "Item not found")
		return
	}
	switch what {
	case "Children":
		if f.busyOnce {
			f.busyOnce = false
			w.Header().Set("Retry-After", "1")
			oerr(429, "Too many requests")
			return
		}
		var kids []map[string]any
		for _, it := range f.items {
			if it.parent != id {
				continue
			}
			v := map[string]any{"Id": it.id, "Name": it.name, "FileSizeBytes": len(it.data), "odata.type": "ShareFile.Api.Models.File"}
			if it.folder {
				v["odata.type"], v["FileCount"] = "ShareFile.Api.Models.Folder", 0
			}
			kids = append(kids, v)
		}
		kids = append(kids, map[string]any{"Id": "link1", "Name": "A link", "odata.type": "ShareFile.Api.Models.Link"})
		// Two to a page, so the toolkit has to follow odata.nextLink.
		skip, _ := strconv.Atoi(r.URL.Query().Get("$skip"))
		end := min(skip+2, len(kids))
		page := map[string]any{"value": kids[skip:end]}
		if end < len(kids) {
			page["odata.nextLink"] = fmt.Sprintf("%s/sf/v3/Items(%s)/Children?includeDeleted=false&$skip=%d", f.url, id, end)
		}
		reply(200, page)
	case "Folder":
		var body struct{ Name string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		if r.URL.Query().Get("overwrite") != "false" {
			oerr(400, "overwrite must be false in this test")
			return
		}
		if f.child(id, body.Name) != nil {
			oerr(409, "An item with this name already exists")
			return
		}
		it := f.add(id, body.Name, true, nil)
		reply(200, map[string]any{"Id": it.id, "Name": it.name, "odata.type": "ShareFile.Api.Models.Folder"})
	case "Upload2":
		var spec map[string]any
		_ = json.NewDecoder(r.Body).Decode(&spec)
		f.specs = append(f.specs, spec)
		spec["_parent"] = id
		uid := fmt.Sprintf("u%d", len(f.specs))
		f.pending[uid] = spec
		reply(200, map[string]any{"ChunkUri": f.url + "/upload/" + uid, "FinishUri": f.url + "/finish/" + uid, "Method": "Standard"})
	case "Download":
		http.Redirect(w, r, f.url+"/dl/"+id, http.StatusFound)
	}
}

func addFakeShareFileServer(t *testing.T, password string) (FileServer, error) {
	t.Helper()
	keyring.MockInit() // never the real credential store in tests
	t.Setenv("APRICOT_TOOLKIT_SHAREFILE", "1")
	s, err := normalizeSettings(map[string]any{"protocol": "sharefile", "host": "https://Acme.sharefile.com/home/shared", "username": "kim@example.org"})
	if err != nil {
		t.Fatal(err)
	}
	if s.Host != "acme.sharefile.com" || s.Protocol != "sharefile" {
		t.Fatalf("settings: %+v", s)
	}
	creds := ServerCredentials{Password: password, ClientID: "cid", ClientSecret: "csecret"}
	if _, _, err := testServer(s, creds); err != nil {
		return FileServer{}, err
	}
	srv, err := addServer("ShareFile", s, creds, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = removeServer(srv.ID) })
	return srv, nil
}

func TestShareFileSignIn(t *testing.T) {
	setupDownloadTest(t)
	newFakeShareFile(t)
	_, err := addFakeShareFileServer(t, "wrong")
	if err == nil || !strings.Contains(err.Error(), "didn't accept the sign-in") || !strings.Contains(err.Error(), "username or password is incorrect") {
		t.Fatalf("wrong password: %v", err)
	}
	for in, want := range map[string]string{"acme": "acme.sharefile.com", " ACME.sharefile.eu ": "acme.sharefile.eu", "https://acme.sharefile.com/app/#/home": "acme.sharefile.com"} {
		if got, err := sharefileHost(in); err != nil || got != want {
			t.Errorf("%q: %q %v", in, got, err)
		}
	}
	if _, err := sharefileHost("not a host"); err == nil {
		t.Error("a bad address was accepted")
	}
	t.Setenv("APRICOT_TOOLKIT_SHAREFILE", "")
	if s, _ := normalizeSettings(map[string]any{"protocol": "sharefile", "host": "acme", "username": "kim"}); s.Protocol == "sharefile" {
		t.Fatal("ShareFile is available while hidden")
	}
}

// A whole download job saved to ShareFile: folders made once, files under their final names with their
// dates, a busy answer and a sign-in that runs out along the way, and a second run finding every file.
func TestShareFileDownloadJob(t *testing.T) {
	_, _ = setupDownloadTest(t)
	sf := newFakeShareFile(t)
	sf.mu.Lock()
	sf.add("home", "Exports", true, nil)
	sf.busyOnce = true
	sf.expireAt = 25
	sf.mu.Unlock()
	server, err := addFakeShareFileServer(t, "pw")
	if err != nil {
		t.Fatal(err)
	}

	// Browsing: the two top folders, then a real folder.
	b, err := browseServer(server.ID, "")
	if err != nil || b.Dir != "/" || len(b.Entries) != 2 || b.Entries[0].Name != "Personal Folders" {
		t.Fatalf("top: %+v %v", b, err)
	}
	b, err = browseServer(server.ID, "/Personal Folders")
	if err != nil || len(b.Entries) != 1 || b.Entries[0].Name != "Exports" || b.Entries[0].Type != "dir" || b.Parent == nil || *b.Parent != "/" {
		t.Fatalf("Personal Folders: %+v %v", b, err)
	}

	// The top folders can't take files.
	req := dlRequest("")
	req.Destination = FileLocation{Kind: "server", ServerID: server.ID, Root: "/Shared Folders"}
	if msg := checkError(t, req); !strings.Contains(msg, "inside Personal Folders") {
		t.Fatalf("top folder: %q", msg)
	}

	req.Destination.Root = "/Personal Folders/Exports"
	ch := checkDownload(t, req)
	if ch.plan.Folder != "/Personal Folders/Exports/Apricot files - Client Intake - "+time.Now().Format("2006-01-02") {
		t.Fatalf("folder %q", ch.plan.Folder)
	}
	s, err := ch.startJob(0, nil)
	if err != nil {
		t.Fatal(err)
	}
	j := getJob(s.ID)
	sum := waitForJob(t, j)
	if sum.State != "done" || sum.Counts["verified"] != 5 {
		t.Fatalf("job: %s %v", sum.State, sum.Counts)
	}

	sf.mu.Lock()
	exports := sf.child("home", "Exports")
	got := sf.files(exports.id, "")
	specs := sf.specs
	signIns, authOK := sf.signIns, sf.authHdrOK
	sf.mu.Unlock()
	folder := "Apricot files - Client Intake - " + time.Now().Format("2006-01-02")
	consent := folder + "/Jane Smith (25669)/Consent Form/25669 Jane Smith - 2026-03-04 consent.pdf"
	if got[consent] != "file consent.pdf of record 25669" {
		t.Fatalf("consent: %q; have %v", got[consent], keys(got))
	}
	if len(got) != 6 {
		t.Fatalf("%d files: %v", len(got), keys(got))
	}
	rows, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(got[folder+"/files.csv"], "\ufeff"))).ReadAll()
	if err != nil || len(rows) != 6 {
		t.Fatalf("files.csv: %v %d rows", err, len(rows))
	}
	for p := range got {
		if strings.HasSuffix(p, ".part") {
			t.Fatalf("left %s", p)
		}
	}
	// One folder each, however many workers needed it.
	sf.mu.Lock()
	seen := map[string]int{}
	for _, it := range sf.items {
		if it.folder {
			seen[it.parent+"/"+strings.ToLower(it.name)]++
		}
	}
	sf.mu.Unlock()
	for k, n := range seen {
		if n > 1 {
			t.Fatalf("folder made %d times: %s", n, k)
		}
	}
	// What went with each upload.
	var sawConsent bool
	for _, sp := range specs {
		if sp["Method"] != "standard" || sp["Raw"] != true || sp["Notify"] != false || sp["Overwrite"] != true {
			t.Fatalf("upload: %v", sp)
		}
		if sp["FileName"] == path0(consent) {
			sawConsent = true
			if sp["ClientModifiedDate"] != "2026-03-04T16:00:00Z" || sp["FileSize"] != float64(len("file consent.pdf of record 25669")) {
				t.Fatalf("consent upload: %v", sp)
			}
		}
	}
	if !sawConsent {
		t.Fatal("no upload for the consent form")
	}
	if signIns < 3 { // the test, the job, and again after the sign-in ran out
		t.Fatalf("%d sign-ins: the sign-in never ran out", signIns)
	}
	if !authOK {
		t.Fatal("the sign-in header went to an upload address")
	}

	// Reading a file back (what Attach files would do).
	data, err := readServer(server.ID, "/Personal Folders/Exports", consent)
	if err != nil || string(data) != "file consent.pdf of record 25669" {
		t.Fatalf("read: %q %v", data, err)
	}

	// Running the items again finds every file there.
	uploads := len(specs)
	if _, err := database().Exec("DELETE FROM job_results WHERE job_id = ?", j.meta.ID); err != nil {
		t.Fatal(err)
	}
	j.mu.Lock()
	j.recount()
	j.meta.State = "paused"
	j.mu.Unlock()
	j.start(0)
	sum = waitForJob(t, j)
	sf.mu.Lock()
	again := len(sf.specs) - uploads
	sf.mu.Unlock()
	if sum.Counts["already"] != 5 || again != 1 { // only files.csv is sent again
		t.Fatalf("again: %v, %d uploads", sum.Counts, again)
	}
	if n := len(sfStaged); n != 0 {
		t.Fatalf("%d files still waiting", n)
	}
}

// checkError runs a Check that should fail and returns its message.
func checkError(t *testing.T, req DownloadRequest) string {
	t.Helper()
	id, err := startDownloadCheck("dl-conn", req)
	if err != nil {
		return err.Error()
	}
	ch, _ := downloadCheck(id)
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		ch.mu.Lock()
		done, msg := ch.plan.Done, ch.plan.Error
		ch.mu.Unlock()
		if done {
			return msg
		}
	}
	t.Fatal("the check didn't finish")
	return ""
}

func path0(p string) string { return p[strings.LastIndex(p, "/")+1:] }
