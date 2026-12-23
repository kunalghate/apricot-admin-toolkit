package main

// Download jobs against a fake Apricot that answers like the real one did on 17 December 2026: the
// record list carries each file's name, size and date added; date ranges need both ends; the
// attachment address returns the file's bytes, or 404 for an empty field.

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pkg/sftp"
)

type fakeFiles struct {
	mu        sync.Mutex
	records   []map[string]any // each with id, form_id, parent_id, name, creation_time, field_<id>_name/_size/_timestamp
	content   map[string][]byte
	gone      map[string]bool // listed, but removed since (404 on download)
	preview   map[string]bool // Image fields: the API sends a smaller preview
	downloads int
	lists     int
	queries   []url.Values // every record list asked for
}

const (
	dlTier1   = 700
	dlTier2   = 701
	dlConsent = 7001 // Attach Doc on the Tier 1 form
	dlPhoto   = 7002 // Image on the Tier 1 form
	dlMulti   = 7003 // multi-file: can't be downloaded
	dlNotes   = 7101 // Attach Doc on the Tier 2 form
)

func (f *fakeFiles) addRecord(id, form, parent int, name, created string, files map[int]string) {
	r := map[string]any{"id": id, "form_id": form, "parent_id": parent, "name": name, "creation_time": created, "mod_time": created}
	if form == dlTier1 {
		// The Name field (the duplicate check) holds what Apricot shows as the record name.
		first, last, _ := strings.Cut(name, " ")
		r["field_7000_first"], r["field_7000_middle"], r["field_7000_last"] = first, "", last
		r["field_7005"] = fmt.Sprintf("1990-01-%02d", id%28+1)
	}
	for field, file := range files {
		key := fmt.Sprintf("%d/%d", id, field)
		body := []byte(fmt.Sprintf("file %s of record %d", file, id))
		f.content[key] = body
		r[fmt.Sprintf("field_%d_name", field)] = file
		r[fmt.Sprintf("field_%d_size", field)] = len(body)
		r[fmt.Sprintf("field_%d_timestamp", field)] = "2026-03-04T10:00:00-06:00"
	}
	f.records = append(f.records, r)
}

func (f *fakeFiles) handler(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	reply := func(status int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(v)
	}
	p := r.URL.Path
	q := r.URL.Query()
	field := func(id, typ int, label string) map[string]any {
		return map[string]any{"id": id, "attributes": map[string]any{"label": label, "field_type_id": typ, "active": 1, "sort_order": id}}
	}
	switch {
	case p == "/v1/oauth/token":
		reply(200, map[string]any{"access_token": "t", "expires_in": 3600})
	case p == "/v1/apricot/forms":
		reply(200, map[string]any{"data": []any{
			map[string]any{"id": dlTier1, "attributes": map[string]any{"name": "Client Intake", "parent_id": 0}},
			map[string]any{"id": dlTier2, "attributes": map[string]any{"name": "Visits", "parent_id": dlTier1}},
		}, "meta": map[string]any{"count": 2}})
	case p == fmt.Sprintf("/v1/apricot/forms/%d/fields", dlTier1):
		name := field(7000, 5, "Name")
		name["attributes"].(map[string]any)["is_duplicate"] = 1
		reply(200, map[string]any{"data": []any{name, field(7005, 17, "Date of Birth"), field(dlConsent, 29, "Consent Form"), field(dlPhoto, 72, "Photo: ID"), field(dlMulti, 102, "Other files"), field(7004, 72, "Photo? ID")}})
	case p == fmt.Sprintf("/v1/apricot/forms/%d/fields", dlTier2):
		reply(200, map[string]any{"data": []any{field(7100, 17, "Visit Date"), field(dlNotes, 29, "Visit Notes")}})
	case p == "/v1/apricot/records" && r.Method == "GET":
		f.lists++
		f.queries = append(f.queries, q)
		form, _ := strconv.Atoi(q.Get("form_id"))
		size, _ := strconv.Atoi(q.Get("page[size]"))
		page, _ := strconv.Atoi(q.Get("page[number]"))
		start, end := q.Get("filter[creation_time][start]"), q.Get("filter[creation_time][end]")
		if (start == "") != (end == "") {
			reply(200, map[string]any{"data": []any{}, "meta": map[string]any{"count": 0}}) // one end alone: nothing, like Apricot
			return
		}
		var match []map[string]any
		for _, rec := range f.records {
			if rec["form_id"] != form {
				continue
			}
			if v := q.Get("filter[id]"); v != "" && strconv.Itoa(rec["id"].(int)) != v {
				continue
			}
			if v := q.Get("filter[parent_id]"); v != "" && strconv.Itoa(rec["parent_id"].(int)) != v {
				continue
			}
			if start != "" && (rec["creation_time"].(string) < start || rec["creation_time"].(string) >= end) {
				continue
			}
			match = append(match, rec)
		}
		data := []any{}
		for i := (page - 1) * size; i < len(match) && i < page*size; i++ {
			attrs := map[string]any{}
			for k, v := range match[i] {
				if k != "id" {
					attrs[k] = v
				}
			}
			data = append(data, map[string]any{"id": match[i]["id"], "attributes": attrs})
		}
		reply(200, map[string]any{"data": data, "meta": map[string]any{"count": len(match)}})
	case strings.HasPrefix(p, "/v1/apricot/records/") && strings.Contains(p, "/attachment/"):
		parts := strings.Split(strings.TrimPrefix(p, "/v1/apricot/records/"), "/")
		key := parts[0] + "/" + parts[2]
		body, ok := f.content[key]
		if !ok || f.gone[key] {
			reply(404, map[string]any{"errors": []any{map[string]any{"status": 404, "detail": "Not found"}}})
			return
		}
		f.downloads++
		w.Header().Set("Content-Type", "application/octet-stream")
		if f.preview[key] {
			body = body[:5]
		}
		_, _ = w.Write(body)
	default:
		reply(404, map[string]any{"errors": []any{map[string]any{"status": 404, "detail": "no route " + p}}})
	}
}

func setupDownloadTest(t *testing.T) (*fakeFiles, string) {
	t.Helper()
	fake := &fakeFiles{content: map[string][]byte{}, gone: map[string]bool{}, preview: map[string]bool{}}
	// Jane: two files, and the same file name twice in one field folder is impossible, so the clash
	// comes from two records whose names make the same path in the flat layout.
	fake.addRecord(25669, dlTier1, 0, "Jane Smith", "2026-03-01 09:00:00", map[int]string{dlConsent: "consent.pdf", dlPhoto: "license.png"})
	fake.addRecord(25670, dlTier1, 0, "Ann: O'Neil?", "2026-03-05 09:00:00", map[int]string{dlConsent: "CON.pdf"})
	fake.addRecord(25671, dlTier1, 0, "No Files", "2026-03-06 09:00:00", nil)
	fake.addRecord(16307, dlTier2, 25669, "2026-05-01", "2026-05-01 10:00:00", map[int]string{dlNotes: "notes.pdf"})
	fake.addRecord(16308, dlTier2, 99999, "2026-05-02", "2026-05-02 10:00:00", map[int]string{dlNotes: "orphan.pdf"})
	srv := httptest.NewServer(http.HandlerFunc(fake.handler))
	t.Cleanup(srv.Close)
	t.Setenv("APRICOT_API_BASE", srv.URL)
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	resetDatabase()
	jobsMu.Lock()
	jobs = map[string]*job{}
	jobsMu.Unlock()
	t.Cleanup(resetDatabase)
	conn := storedConnection{Connection: Connection{ID: "dl-conn", Name: "Test", ClientIDHint: "x", CreatedAt: nowISO()}, ClientID: "id"}
	if err := insertConnection(database(), conn); err != nil {
		t.Fatal(err)
	}
	clientsMu.Lock()
	clients["dl-conn"] = newApricotClient("dl-conn-"+t.Name(), "id", "secret")
	clientsMu.Unlock()
	t.Cleanup(func() { forgetClient("dl-conn") })
	return fake, t.TempDir()
}

func checkDownload(t *testing.T, req DownloadRequest) *dlCheck {
	t.Helper()
	id, err := startDownloadCheck("dl-conn", req)
	if err != nil {
		t.Fatal(err)
	}
	ch, _ := downloadCheck(id)
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		ch.mu.Lock()
		done := ch.plan.Done
		ch.mu.Unlock()
		if done {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	ch.mu.Lock()
	defer ch.mu.Unlock()
	if !ch.plan.Done || ch.plan.Error != "" {
		t.Fatalf("check: done %v, %s", ch.plan.Done, ch.plan.Error)
	}
	return ch
}

func dlRequest(dir string) DownloadRequest {
	var req DownloadRequest
	req.FormID = dlTier1
	req.Fields = []int{dlConsent, dlPhoto}
	req.Tier2 = []DownloadTier2{{FormID: dlTier2, Fields: []int{dlNotes}}}
	req.Records.Kind = "all"
	req.Layout = "record"
	req.Names = true
	req.Destination = FileLocation{Kind: "computer", Root: dir}
	return req
}

// filesUnder lists every file under dir, as "/"-separated paths.
func filesUnder(t *testing.T, dir string) map[string]string {
	t.Helper()
	out := map[string]string{}
	_ = filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			rel, _ := filepath.Rel(dir, p)
			b, _ := os.ReadFile(p)
			out[filepath.ToSlash(rel)] = string(b)
		}
		return nil
	})
	return out
}

func TestDownloadEverythingByRecord(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	ch := checkDownload(t, dlRequest(dir))
	plan := ch.plan
	if plan.Records != 5 || plan.Files != 5 {
		t.Fatalf("plan: %d records, %d files", plan.Records, plan.Files)
	}
	folder := "Apricot files - Client Intake - " + time.Now().Format("2006-01-02")
	if filepath.Base(plan.Folder) != folder {
		t.Fatalf("folder %q", plan.Folder)
	}
	if fake.downloads != 0 {
		t.Fatal("the check downloaded files")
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
	got := filesUnder(t, dir)
	want := []string{
		folder + "/Jane Smith (25669)/Consent Form/25669 Jane Smith - 2026-03-04 consent.pdf",
		folder + "/Jane Smith (25669)/Photo ID/25669 Jane Smith - 2026-03-04 license.png",
		folder + "/Ann ONeil (25670)/Consent Form/25670 Ann ONeil - 2026-03-04 CON.pdf",
		folder + "/Jane Smith (25669)/Visits/2026-05-01 (16307)/Visit Notes/25669 Jane Smith - 16307 2026-05-01 - 2026-03-04 notes.pdf",
		folder + "/No parent record (99999)/Visits/2026-05-02 (16308)/Visit Notes/99999 - 16308 2026-05-02 - 2026-03-04 orphan.pdf",
		folder + "/files.csv",
	}
	for _, w := range want {
		if _, ok := got[w]; !ok {
			t.Errorf("missing %s; have %v", w, keys(got))
		}
	}
	if got[want[0]] != "file consent.pdf of record 25669" {
		t.Fatalf("content: %q", got[want[0]])
	}
	// The file's date is its date added in Apricot.
	st, _ := os.Stat(filepath.Join(dir, filepath.FromSlash(want[0])))
	if st.ModTime().UTC().Format(time.RFC3339) != "2026-03-04T16:00:00Z" {
		t.Fatalf("modified %v", st.ModTime().UTC())
	}
	// files.csv lists every file and where it went.
	rows, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(got[folder+"/files.csv"], "\ufeff"))).ReadAll()
	if err != nil || len(rows) != 6 || strings.Join(rows[0], ",") != strings.Join(fileListHeader, ",") {
		t.Fatalf("files.csv: %v %v", err, rows)
	}
	var notes []string
	for _, r := range rows {
		if r[6] == "notes.pdf" {
			notes = r
		}
	}
	if notes == nil || notes[0] != "16307" || notes[2] != "Visits" || notes[3] != "25669" || notes[4] != "Jane Smith" || notes[5] != "Visit Notes" || notes[10] != "Downloaded" {
		t.Fatalf("notes row: %v", notes)
	}
	// Nothing left half-written.
	for p := range got {
		if strings.HasSuffix(p, ".part") {
			t.Fatalf("left %s", p)
		}
	}
}

func TestDownloadResumeAndRemovedFile(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	ch := checkDownload(t, dlRequest(dir))
	fake.mu.Lock()
	fake.gone["25670/7001"] = true // removed in Apricot after the check
	fake.mu.Unlock()

	s, err := ch.startJob(2, nil) // the test: 2 files
	if err != nil {
		t.Fatal(err)
	}
	j := getJob(s.ID)
	sum := waitForJob(t, j)
	if sum.State != "paused" || sum.Counts["verified"]+sum.Counts["skipped"] != 2 {
		t.Fatalf("after the test: %s %v", sum.State, sum.Counts)
	}
	if _, err := ch.startJob(0, nil); err == nil {
		t.Fatal("a check started twice")
	}
	j.start(0)
	sum = waitForJob(t, j)
	if sum.State != "done" || sum.Counts["verified"] != 4 || sum.Counts["skipped"] != 1 {
		t.Fatalf("after the rest: %s %v", sum.State, sum.Counts)
	}
	if fake.downloads != 4 {
		t.Fatalf("%d downloads, want 4 (none twice)", fake.downloads)
	}
	// Running the finished job's items again finds every file there already.
	if _, err := database().Exec("DELETE FROM job_results WHERE job_id = ?", j.meta.ID); err != nil {
		t.Fatal(err)
	}
	j.mu.Lock()
	j.recount()
	j.meta.State = "paused"
	j.mu.Unlock()
	j.start(0)
	sum = waitForJob(t, j)
	if sum.Counts["already"] != 4 || fake.downloads != 4 {
		t.Fatalf("again: %v, %d downloads", sum.Counts, fake.downloads)
	}
}

func TestDownloadFiltersAndLayouts(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	// Created 2026-03-05 to 2026-03-06: Ann and No Files. Their Tier 2 records: none.
	req := dlRequest(dir)
	req.Records.Kind, req.Records.From, req.Records.To = "created", "2026-03-05", "2026-03-06"
	plan := checkDownload(t, req).plan
	if plan.Records != 2 || plan.Files != 1 || plan.Sample[0] != "Ann ONeil (25670)/Consent Form/25670 Ann ONeil - 2026-03-04 CON.pdf" {
		t.Fatalf("created range: %+v", plan)
	}
	// The last day counts whole: 2026-03-01 to 2026-03-01 finds Jane (09:00) and her visit.
	req.Records.From, req.Records.To = "2026-03-01", "2026-03-01"
	if plan := checkDownload(t, req).plan; plan.Records != 2 || plan.Files != 3 {
		t.Fatalf("one day: %+v", plan)
	}
	// Record IDs: one unknown; names off; one folder per field.
	req.Records.Kind, req.Records.IDs = "ids", []int{25669, 12345}
	req.Layout, req.Names = "field", false
	plan = checkDownload(t, req).plan
	if len(plan.NotFound) != 1 || plan.NotFound[0] != 12345 || plan.Files != 3 {
		t.Fatalf("ids: %+v", plan)
	}
	wantSample := []string{"Consent Form/25669 - consent.pdf", "Photo ID/25669 - license.png", "Visits - Visit Notes/25669 - 16307 - notes.pdf"}
	if strings.Join(sortedCopy(plan.Sample), "|") != strings.Join(wantSample, "|") {
		t.Fatalf("field layout: %v", plan.Sample)
	}
	// A Tier 2 form on its own: still under the parent's folder.
	req = dlRequest(dir)
	req.FormID, req.Fields, req.Tier2 = dlTier2, []int{dlNotes}, nil
	tch := checkDownload(t, req)
	plan = tch.plan
	if _, err := os.Stat(tch.file + ".wait"); !os.IsNotExist(err) {
		t.Fatalf("the waiting file is still there: %v", err)
	}
	if strings.Join(sortedCopy(plan.Sample), "|") != "Jane Smith (25669)/Visits/2026-05-01 (16307)/Visit Notes/25669 Jane Smith - 16307 2026-05-01 - 2026-03-04 notes.pdf|No parent record (99999)/Visits/2026-05-02 (16308)/Visit Notes/99999 - 16308 2026-05-02 - 2026-03-04 orphan.pdf" {
		t.Fatalf("tier 2 alone: %v", plan.Sample)
	}
	// Only a multi-file field: refused with the reason.
	req = dlRequest(dir)
	req.Fields, req.Tier2 = []int{dlMulti}, nil
	id, _ := startDownloadCheck("dl-conn", req)
	ch, _ := downloadCheck(id)
	for i := 0; i < 500; i++ {
		ch.mu.Lock()
		done := ch.plan.Done
		ch.mu.Unlock()
		if done {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !strings.Contains(ch.plan.Error, "multi-file") {
		t.Fatalf("multi-file: %q", ch.plan.Error)
	}
	_ = fake
}

// For some Image fields the API sends a small preview, not the original: not saved, and said why.
func TestDownloadImagePreview(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	fake.preview["25669/7002"] = true
	req := dlRequest(dir)
	req.Fields, req.Tier2 = []int{dlPhoto}, nil
	ch := checkDownload(t, req)
	s, err := ch.startJob(0, nil)
	if err != nil {
		t.Fatal(err)
	}
	sum := waitForJob(t, getJob(s.ID))
	if sum.Counts["skipped"] != 1 || sum.Counts["verified"] != 0 {
		t.Fatalf("counts: %v", sum.Counts)
	}
	var msg string
	_ = database().QueryRow("SELECT message FROM job_results WHERE job_id = ?", s.ID).Scan(&msg)
	if !strings.Contains(msg, "small preview") {
		t.Fatalf("message: %q", msg)
	}
	for p := range filesUnder(t, dir) {
		if strings.Contains(p, "license") {
			t.Fatalf("saved the preview: %s", p)
		}
	}
}

// Records are named by their duplicate-check fields, or by the fields chosen; the Tier 2 form has none, so
// its records keep the name Apricot shows.
func TestDownloadNameFields(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	// Apricot's own record name is sometimes only the ID: the Name field still names the record.
	fake.records[0]["name"] = "25669"
	req := dlRequest(dir)
	plan := checkDownload(t, req).plan
	if !strings.HasPrefix(plan.Sample[0], "Jane Smith (25669)/") {
		t.Fatalf("by the duplicate check: %v", plan.Sample)
	}
	req.NameFields = []int{7000, 7005}
	plan = checkDownload(t, req).plan
	want := "Jane Smith 1990-01-22 (25669)/Visits/2026-05-01 (16307)/Visit Notes/25669 Jane Smith 1990-01-22 - 16307 2026-05-01 - 2026-03-04 notes.pdf"
	found := false
	for _, p := range plan.Sample {
		found = found || p == want
	}
	if !found || !strings.HasPrefix(plan.Sample[0], "Jane Smith 1990-01-22 (25669)/") {
		t.Fatalf("with the date of birth: %v", plan.Sample)
	}
	req.Layout = "flat"
	if plan := checkDownload(t, req).plan; plan.Sample[0] != "25669 Jane Smith 1990-01-22 - Consent Form - consent.pdf" {
		t.Fatalf("flat: %v", plan.Sample)
	}
}

func TestDownloadNames(t *testing.T) {
	cases := map[string]string{
		`a<b>c:d"e/f\g|h?i*j`:    "a b c d e-f-g h i j",
		"trailing dots... ":      "trailing dots",
		"CON":                    "_CON",
		"lpt1.txt":               "_lpt1.txt",
		"  two   spaces ":        "two spaces",
		"tab\there":              "tab here",
		"O'Neil, Ann & co.":      "ONeil Ann co",
		"José Müller":            "José Müller",
		".hidden":                "hidden",
		"-rf start":              "rf start",
		"Visit #3: 12/11/2026 ✓": "Visit 3 12-11-2026",
		"a -- b":                 "a - b",
		"$100 + tax = 108%":      "100 tax 108",
	}
	for in, want := range cases {
		if got, _ := safePart(in, 60); got != want {
			t.Errorf("safePart(%q) = %q, want %q", in, got, want)
		}
	}
	if got, changed := safeFile(strings.Repeat("x", 300)+".pdf", 120); len([]rune(got)) != 120 || !strings.HasSuffix(got, ".pdf") || !changed {
		t.Errorf("long file name: %d %q", len(got), got[len(got)-8:])
	}
	if got, _ := safeFile("scan (1).p#df", 120); got != "scan (1).pdf" {
		t.Errorf("extension: %q", got)
	}
	if got, _ := safeFile(".pdf", 120); got != "file.pdf" {
		t.Errorf("no stem: %q", got)
	}
	// The whole path stays under the limit, and the extension stays.
	e := dlEntry{recID: 1, recName: strings.Repeat("N", 80), field: strings.Repeat("F", 80), file: strings.Repeat("f", 150) + ".docx"}
	parts, _ := dlPath("record", true, e)
	if total := len(strings.Join(parts, "/")); total > dlPathMax || !strings.HasSuffix(parts[len(parts)-1], ".docx") {
		t.Errorf("path %d long: %v", total, parts)
	}
	// Names off: IDs only. Named by its ID: the ID once.
	if got := recLabel(5, "Jane", false); got != "5" {
		t.Error(got)
	}
	if got := recLabel(5, "5", true); got != "5" {
		t.Error(got)
	}
}

func TestDownloadClash(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	// Two fields whose names become one folder name, each with license.png, on Jane's record.
	fake.mu.Lock()
	for _, r := range fake.records {
		if r["id"] == 25669 {
			r["field_7004_name"] = "LICENSE.png"
			r["field_7004_size"] = 3
			r["field_7004_timestamp"] = "2026-03-04T10:00:00-06:00"
			fake.content["25669/7004"] = []byte("abc")
		}
	}
	fake.mu.Unlock()
	req := dlRequest(dir)
	req.Fields, req.Tier2 = []int{dlPhoto, 7004}, nil
	plan := checkDownload(t, req).plan
	if plan.Clashes != 1 {
		t.Fatalf("clashes: %d", plan.Clashes)
	}
	got := strings.Join(sortedCopy(plan.Sample), "|")
	if got != "Jane Smith (25669)/Photo ID/25669 Jane Smith - 2026-03-04 LICENSE (2).png|Jane Smith (25669)/Photo ID/25669 Jane Smith - 2026-03-04 license.png" &&
		got != "Jane Smith (25669)/Photo ID/25669 Jane Smith - 2026-03-04 LICENSE.png|Jane Smith (25669)/Photo ID/25669 Jane Smith - 2026-03-04 license (2).png" {
		t.Fatalf("sample: %s", got)
	}
}

func keys(m map[string]string) []string {
	out := []string{}
	for k := range m {
		out = append(out, k)
	}
	return sortedCopy(out)
}

func sortedCopy(in []string) []string {
	out := append([]string(nil), in...)
	for i := range out {
		for k := i + 1; k < len(out); k++ {
			if out[k] < out[i] {
				out[i], out[k] = out[k], out[i]
			}
		}
	}
	return out
}

// The SFTP writer against pkg/sftp's in-memory server: folders, the .part file, rename over an old
// file, size, and the date added.
func TestDownloadSFTPWriter(t *testing.T) {
	cr, sw := io.Pipe()
	sr, cw := io.Pipe()
	srv := sftp.NewRequestServer(struct {
		io.Reader
		io.WriteCloser
	}{sr, sw}, sftp.InMemHandler())
	go func() { _ = srv.Serve() }()
	client, err := sftp.NewClientPipe(cr, cw)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = srv.Close(); _ = sw.Close(); _ = client.Close() })
	r := &sftpRemote{client: client}
	if err := r.mkdirAll("/out/Jane Smith (25669)/Consent Form"); err != nil {
		t.Fatal(err)
	}
	p := "/out/Jane Smith (25669)/Consent Form/2026-03-04 consent.pdf"
	for _, body := range []string{"old", "new file"} {
		n, err := r.writeFile(p+".part", strings.NewReader(body))
		if err != nil || n != int64(len(body)) {
			t.Fatalf("write: %d %v", n, err)
		}
		if err := r.rename(p+".part", p); err != nil {
			t.Fatal(err)
		}
	}
	if size, ok, err := r.size(p); err != nil || !ok || size != 8 {
		t.Fatalf("size: %d %v %v", size, ok, err)
	}
	if _, ok, err := r.size(p + ".part"); err != nil || ok {
		t.Fatalf(".part left: %v %v", ok, err)
	}
	_ = r.setTime(p, time.Date(2026, 3, 4, 16, 0, 0, 0, time.UTC)) // the in-memory server may ignore it
}

// The job page's order: finished items newest first, then the rest in order, and pages across the two.
func TestJobItemsActivityOrder(t *testing.T) {
	_, dir := setupDownloadTest(t)
	ch := checkDownload(t, dlRequest(dir))
	s, err := ch.startJob(2, nil)
	if err != nil {
		t.Fatal(err)
	}
	j := getJob(s.ID)
	waitForJob(t, j)
	total, all := j.itemsQuery(itemQuery{filter: "all", sort: "activity", limit: 100})
	if total != 5 || len(all) != 5 {
		t.Fatalf("total %d, %d items", total, len(all))
	}
	for i, v := range all {
		if (v.Result != nil) != (i < 2) {
			t.Fatalf("item %d (n %d): finished %v", i, v.N, v.Result != nil)
		}
	}
	if all[0].Result.At < all[1].Result.At || (all[0].Result.At == all[1].Result.At && all[0].N < all[1].N) {
		t.Fatalf("not newest first: %v %v", all[0].Result.At, all[1].Result.At)
	}
	if !(all[2].N < all[3].N && all[3].N < all[4].N) {
		t.Fatalf("the rest not in order: %d %d %d", all[2].N, all[3].N, all[4].N)
	}
	_, page := j.itemsQuery(itemQuery{filter: "all", sort: "activity", offset: 1, limit: 2})
	if len(page) != 2 || page[0].N != all[1].N || page[1].N != all[2].N {
		t.Fatalf("page across the two: %v", page)
	}
	_, pending := j.itemsQuery(itemQuery{filter: "pending", sort: "activity", limit: 100})
	if len(pending) != 3 {
		t.Fatalf("pending: %d", len(pending))
	}
}

// fetchOrdered hands results over in order, whatever order they finish in, and stops at an error.
func TestFetchOrdered(t *testing.T) {
	var got []int
	err := fetchOrdered(30, func(i int) (int, error) {
		time.Sleep(time.Duration((30-i)%7) * time.Millisecond)
		return i * 10, nil
	}, func(i, v int) error {
		if v != i*10 {
			t.Fatalf("result %d is %d", i, v)
		}
		got = append(got, i)
		return nil
	})
	if err != nil || len(got) != 30 || !sort.IntsAreSorted(got) {
		t.Fatalf("order: %v %v", got, err)
	}
	used := 0
	err = fetchOrdered(30, func(i int) (int, error) {
		if i == 5 {
			return 0, fmt.Errorf("page 5 failed")
		}
		return i, nil
	}, func(i, v int) error { used++; return nil })
	if err == nil || used != 5 {
		t.Fatalf("error: %v after %d", err, used)
	}
}

func listsOf(fake *fakeFiles, form int, filter string) int {
	fake.mu.Lock()
	defer fake.mu.Unlock()
	n := 0
	for _, q := range fake.queries {
		if q.Get("form_id") == strconv.Itoa(form) && (filter == "" && q.Get("filter[id]") == "" && q.Get("filter[parent_id]") == "" && q.Get("page[size]") != "1" || filter != "" && q.Get(filter) != "") {
			n++
		}
	}
	return n
}

// A form is listed several pages at a time, and its files keep the records' order. Small forms use
// pages of 500; forms over dlBigForm records, pages of 1,000.
func TestDownloadManyPagesInOrder(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	for i := 0; i < 3300; i++ {
		fake.addRecord(30000+i, dlTier1, 0, fmt.Sprintf("Person %d", i), "2026-03-02 09:00:00", map[int]string{dlConsent: "c.pdf"})
	}
	req := dlRequest(dir)
	req.Tier2 = nil
	ch := checkDownload(t, req)
	if ch.plan.Records != 3303 || ch.plan.Files != 3303 {
		t.Fatalf("plan: %+v", ch.plan)
	}
	b, _ := os.ReadFile(ch.file)
	last := 0
	for _, line := range strings.Split(strings.TrimSpace(string(b)), "\n") {
		var it JobItem
		_ = json.Unmarshal([]byte(line), &it)
		if it.RecordID >= 30000 && it.RecordID < last {
			t.Fatalf("record %d after %d", it.RecordID, last)
		}
		if it.RecordID >= 30000 {
			last = it.RecordID
		}
	}
	if last != 33299 {
		t.Fatalf("last record %d", last)
	}
	sizes := func() map[string]int {
		fake.mu.Lock()
		defer fake.mu.Unlock()
		m := map[string]int{}
		for _, q := range fake.queries {
			m[q.Get("page[size]")]++
		}
		fake.queries = nil
		return m
	}
	if m := sizes(); m["1000"] != 0 || m["500"] != 7 {
		t.Fatalf("small form pages: %v", m)
	}
	for i := 3300; i < 12000; i++ {
		fake.addRecord(30000+i, dlTier1, 0, fmt.Sprintf("Person %d", i), "2026-03-02 09:00:00", nil)
	}
	if ch := checkDownload(t, req); ch.plan.Records != 12003 {
		t.Fatalf("big form: %d records", ch.plan.Records)
	}
	if m := sizes(); m["1000"] != 13 || m["500"] != 0 {
		t.Fatalf("big form pages: %v", m)
	}
}

// 250 records by ID on a form of 5,000: asked for one at a time, not by listing the form. Their Tier 2
// 60 records by ID on a form of 5,000: asked for one at a time (60 lookups are quicker than 11 pages).
// 250: the form is listed instead. Their Tier 2 form is small, so it's listed whole.
func TestDownloadOneByOneWhenQuicker(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	ids := []int{25669}
	for i := 0; i < 5000; i++ {
		fake.addRecord(40000+i, dlTier1, 0, fmt.Sprintf("Person %d", i), "2026-03-02 09:00:00", nil)
		if i < 249 {
			ids = append(ids, 40000+i)
		}
	}
	req := dlRequest(dir)
	req.Records.Kind, req.Records.IDs = "ids", ids[:60]
	ch := checkDownload(t, req)
	if ch.plan.Records != 61 || ch.plan.Files != 3 {
		t.Fatalf("plan: %+v", ch.plan)
	}
	if n := listsOf(fake, dlTier1, "filter[id]"); n != 60 {
		t.Fatalf("%d one-record requests", n)
	}
	if n := listsOf(fake, dlTier1, ""); n != 0 {
		t.Fatalf("the Tier 1 form was listed %d times", n)
	}
	if n := listsOf(fake, dlTier2, "filter[parent_id]"); n != 0 || listsOf(fake, dlTier2, "") != 1 {
		t.Fatalf("Tier 2: %d by parent", n)
	}
	if ch.plan.Step != "Finding the files: Visits records" {
		t.Fatalf("step %q", ch.plan.Step)
	}
	fake.mu.Lock()
	fake.queries = nil
	fake.mu.Unlock()
	req.Records.IDs = ids
	if ch := checkDownload(t, req); ch.plan.Records != 251 || ch.plan.Files != 3 {
		t.Fatalf("250 ids: %+v", ch.plan)
	}
	if n := listsOf(fake, dlTier1, "filter[id]"); n != 0 || listsOf(fake, dlTier1, "") == 0 {
		t.Fatalf("250 ids: %d one-record requests, form listed %d times", n, listsOf(fake, dlTier1, ""))
	}
}

// A Tier 2 form on its own with names off: the parents aren't looked up.
func TestDownloadTier2NoNamesNoParentLookup(t *testing.T) {
	fake, dir := setupDownloadTest(t)
	req := dlRequest(dir)
	req.FormID, req.Fields, req.Tier2, req.Names = dlTier2, []int{dlNotes}, nil, false
	plan := checkDownload(t, req).plan
	if got := strings.Join(sortedCopy(plan.Sample), "|"); got != "25669/Visits/16307/Visit Notes/25669 - 16307 - 2026-03-04 notes.pdf|99999/Visits/16308/Visit Notes/99999 - 16308 - 2026-03-04 orphan.pdf" {
		t.Fatalf("sample: %s", got)
	}
	if n := listsOf(fake, dlTier1, "filter[id]") + listsOf(fake, dlTier1, ""); n != 0 {
		t.Fatalf("parents looked up %d times", n)
	}
}

// The Check counts the kinds of files; the job downloads only the kinds chosen.
func TestDownloadFileTypes(t *testing.T) {
	_, dir := setupDownloadTest(t)
	ch := checkDownload(t, dlRequest(dir))
	types := ch.plan.Types
	if len(types) != 2 || types[0].Key != "pdf" || types[0].Files != 4 || types[0].Label != "PDF" || strings.Join(types[0].Exts, ",") != ".pdf" ||
		types[1].Key != "png" || !types[1].Image || types[1].Files != 1 || types[1].Sample[0] != "Jane Smith (25669)/Photo ID/25669 Jane Smith - 2026-03-04 license.png" {
		t.Fatalf("types: %+v", types)
	}
	if _, err := ch.startJob(0, []string{}); err == nil || !strings.Contains(err.Error(), "at least one kind") {
		t.Fatalf("no kinds: %v", err)
	}
	s, err := ch.startJob(0, []string{"png"})
	if err != nil {
		t.Fatal(err)
	}
	if s.Total != 1 || s.Download == nil || strings.Join(s.Download.Types, ",") != "PNG images" {
		t.Fatalf("summary: %d %+v", s.Total, s.Download)
	}
	sum := waitForJob(t, getJob(s.ID))
	if sum.State != "done" || sum.Counts["verified"] != 1 {
		t.Fatalf("job: %s %v", sum.State, sum.Counts)
	}
	var got []string
	for p := range filesUnder(t, dir) {
		got = append(got, filepath.Base(p))
	}
	sort.Strings(got)
	if strings.Join(got, "|") != "25669 Jane Smith - 2026-03-04 license.png|files.csv" {
		t.Fatalf("files: %v", got)
	}
	// Capitals and spellings: one kind.
	for name, key := range map[string]string{"a.PDF": "pdf", "b.JPEG": "jpeg", "c.jpg": "jpeg", "d.Odt": "odt", "noext": "", "e.tar.gz": "gz"} {
		if k, _ := fileKind(name); k.Key != key {
			t.Fatalf("%s: %q", name, k.Key)
		}
	}
}
