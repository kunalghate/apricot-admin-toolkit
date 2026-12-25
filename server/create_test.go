package main

// End-to-end tests of record uploads against a fake Apricot that behaves like the real one did on
// form 118: Apricot's duplicate check refuses matching records, bad options are refused with an
// error list, and (on request) a create succeeds but its answer is lost.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeApricot struct {
	mu      sync.Mutex
	records map[int]map[string]any
	nextID  int
	posts   int
	// loseAnswer: last names whose first create succeeds but answers 502, like a gateway timeout.
	loseAnswer map[string]bool
	// refuse: every create is refused with this option error (the form changed after the check).
	refuse bool
	// noDuplicateCheck: the form has no duplicate check, so nothing in Apricot stops a second copy.
	noDuplicateCheck bool
	puts             int
	// loseUpdate: records whose first update is applied but answered with 502.
	loseUpdate map[int]bool
}

const testForm = 900

func (f *fakeApricot) handler(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	reply := func(status int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(v)
	}
	p := r.URL.Path
	switch {
	case p == "/v1/oauth/token":
		reply(200, map[string]any{"access_token": "t", "expires_in": 3600})
	case p == fmt.Sprintf("/v1/apricot/forms/%d/fields", testForm):
		field := func(id, typ int, label string, req, dup int, opts ...string) map[string]any {
			o := []any{}
			for i, v := range opts {
				o = append(o, map[string]any{"id": id*10 + i, "value": v, "sort_order": i})
			}
			return map[string]any{"id": id, "attributes": map[string]any{"label": label, "field_type_id": typ, "active": 1, "is_required": req, "is_duplicate": dup, "sort_order": id, "field_options": o, "field_properties": []any{}}}
		}
		reply(200, map[string]any{"data": []any{
			field(1, 5, "Name", 1, 1), field(2, 17, "Date of Birth", 1, 1), field(3, 23, "Sport", 1, 0, "Football", "Soccer"), field(4, 1, "Notes", 0, 0), field(5, 29, "Consent Form", 0, 0),
		}})
	case p == "/v1/apricot/records" && r.Method == "POST":
		f.posts++
		var body struct {
			Attributes map[string]any `json:"attributes"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		a := body.Attributes
		if f.refuse {
			reply(500, map[string]any{"errors": []any{map[string]any{"status": 500, "detail": "Error: 'Football' Not a valid option", "meta": map[string]any{"field_id": 3}}}})
			return
		}
		for _, part := range strings.Split(stringify(a["field_3"]), "|") {
			if part != "Football" && part != "Soccer" {
				reply(500, map[string]any{"errors": []any{map[string]any{"status": 500, "detail": fmt.Sprintf("Error: '%s' Not a valid option", part), "meta": map[string]any{"field_id": 3}}}})
				return
			}
		}
		for _, rec := range f.records {
			same := true
			for _, k := range []string{"field_1_first", "field_1_middle", "field_1_last", "field_2"} {
				if !strings.EqualFold(stringify(rec[k]), stringify(a[k])) {
					same = false
				}
			}
			if same && !f.noDuplicateCheck {
				reply(400, map[string]any{"errors": []any{map[string]any{"status": 400, "code": "VALIDATION_ERROR", "detail": "Validation error: is_duplicate field_1_first, field_1_middle, field_1_last, field_2 failed duplicate check"}}})
				return
			}
		}
		f.nextID++
		id := 26000 + f.nextID
		a["form_id"] = testForm
		f.records[id] = a
		last := stringify(a["field_1_last"])
		if f.loseAnswer[last] {
			delete(f.loseAnswer, last)
			reply(502, map[string]any{"message": "Bad Gateway"})
			return
		}
		reply(201, map[string]any{"data": []any{map[string]any{"id": id, "attributes": a}}})
	case p == "/v1/apricot/records" && r.Method == "GET":
		var data []any
		for id, rec := range f.records {
			match := true
			for k, v := range r.URL.Query() {
				if strings.HasPrefix(k, "filter[") {
					key := strings.TrimSuffix(strings.TrimPrefix(k, "filter["), "]")
					if !strings.EqualFold(stringify(rec[key]), v[0]) {
						match = false
					}
				}
			}
			if match {
				data = append(data, map[string]any{"id": id, "attributes": rec})
			}
		}
		reply(200, map[string]any{"data": data})
	case strings.HasPrefix(p, "/v1/apricot/records/") && r.Method == "PUT":
		f.puts++
		var id int
		fmt.Sscanf(strings.TrimPrefix(p, "/v1/apricot/records/"), "%d", &id)
		rec, ok := f.records[id]
		if !ok {
			reply(404, map[string]any{"errors": []any{map[string]any{"status": 404, "detail": "Validation error: Invalid Record ID"}}})
			return
		}
		var body struct {
			Attributes map[string]any `json:"attributes"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		a := body.Attributes
		if fid, isNum := a["form_id"].(float64); !isNum || fmt.Sprint(int(fid)) != fmt.Sprint(rec["form_id"]) {
			reply(500, map[string]any{"errors": []any{map[string]any{"status": 500, "code": "INTERNAL_SERVER_ERROR", "detail": "QueryError: Please try again."}}})
			return
		}
		if v, has := a["field_1_last"]; has && v == "" {
			reply(400, map[string]any{"errors": []any{map[string]any{"status": 400, "detail": "BadRequest: Missing information for Required Field: Name", "meta": map[string]any{"field_id": 1}}}})
			return
		}
		for k, v := range a {
			if v != nil && strings.HasPrefix(k, "field_") {
				rec[k] = v
			}
		}
		if f.loseUpdate[id] {
			delete(f.loseUpdate, id)
			reply(502, map[string]any{"message": "Bad Gateway"})
			return
		}
		reply(200, map[string]any{"data": []any{map[string]any{"id": id, "attributes": rec}}})
	case strings.HasPrefix(p, "/v1/apricot/records/"):
		var id int
		fmt.Sscanf(strings.TrimPrefix(p, "/v1/apricot/records/"), "%d", &id)
		if rec, ok := f.records[id]; ok {
			reply(200, map[string]any{"data": []any{map[string]any{"id": id, "attributes": rec}}})
			return
		}
		reply(404, map[string]any{"errors": []any{map[string]any{"detail": "not found"}}})
	default:
		reply(404, map[string]any{"errors": []any{map[string]any{"detail": "no route " + p}}})
	}
}

// setupLoadTest starts a fake Apricot and a throwaway data folder with its own database, and
// registers a connection without touching the OS credential store.
func setupLoadTest(t *testing.T) (*fakeApricot, *ApricotClient) {
	t.Helper()
	fake := &fakeApricot{records: map[int]map[string]any{}, loseAnswer: map[string]bool{}, loseUpdate: map[int]bool{}}
	srv := httptest.NewServer(http.HandlerFunc(fake.handler))
	t.Cleanup(srv.Close)
	t.Setenv("APRICOT_API_BASE", srv.URL)
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	resetDatabase()
	jobsMu.Lock()
	jobs = map[string]*job{}
	jobsMu.Unlock()
	t.Cleanup(resetDatabase)

	conn := storedConnection{Connection: Connection{ID: "test-conn", Name: "Test", ClientIDHint: "x", CreatedAt: nowISO()}, ClientID: "id"}
	if err := insertConnection(database(), conn); err != nil {
		t.Fatal(err)
	}
	c := newApricotClient("test-conn-"+t.Name(), "id", "secret")
	clientsMu.Lock()
	clients["test-conn"] = c
	clientsMu.Unlock()
	t.Cleanup(func() { forgetClient("test-conn") })
	return fake, c
}

var testMapping = LoadMapping{Fields: []FieldMap{
	{FieldID: 1, Parts: map[string]int{"first": 0, "last": 1}},
	{FieldID: 2, Column: col(2)},
	{FieldID: 3, Column: col(3), Separator: ","},
}}

func csvOf(rows ...[]string) string {
	var b strings.Builder
	b.WriteString("First,Last,DOB,Sports\n")
	for _, r := range rows {
		for i, c := range r {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(`"` + strings.ReplaceAll(c, `"`, `""`) + `"`)
		}
		b.WriteByte('\n')
	}
	return b.String()
}

// checkRows imports a CSV and checks it to the end.
func checkRows(t *testing.T, c *ApricotClient, csvText string, m LoadMapping) CheckSummary {
	t.Helper()
	sheet, err := importSheet("people.csv", strings.NewReader(csvText))
	if err != nil {
		t.Fatal(err)
	}
	s, err := startCheck(c, "test-conn", testForm, sheet.ID, m, nil, CheckFiles{})
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(20 * time.Second)
	for s.State == "running" && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
		if s, err = checkStatus(s.ID); err != nil {
			t.Fatal(err)
		}
	}
	if s.State != "done" {
		t.Fatalf("check: %s %s", s.State, s.Message)
	}
	return s
}

// checkFiles checks rows whose fifth column names a file in loc.
func checkFiles(t *testing.T, c *ApricotClient, csvText string, loc FileLocation) CheckSummary {
	t.Helper()
	sheet, err := importSheet("people.csv", strings.NewReader(csvText))
	if err != nil {
		t.Fatal(err)
	}
	m := testMapping
	m.Fields = append(append([]FieldMap{}, m.Fields...), FieldMap{FieldID: 5, Column: col(4)})
	s, err := startCheck(c, "test-conn", testForm, sheet.ID, m, nil, CheckFiles{Locations: []FileLocation{loc}, Labels: []string{"Files"}, FileLocations: map[int]int{5: 0}})
	for err == nil && s.State == "running" {
		time.Sleep(10 * time.Millisecond)
		s, err = checkStatus(s.ID)
	}
	if err != nil || s.State != "done" || len(s.MappingProblems) > 0 {
		t.Fatalf("check: %+v %v", s, err)
	}
	return s
}

func startLoad(t *testing.T, c *ApricotClient, check CheckSummary) *job {
	t.Helper()
	s, err := createLoadJob(c, "test-conn", LoadRequest{CheckID: check.ID, FormName: "Test"})
	if err != nil {
		t.Fatal(err)
	}
	return getJob(s.ID)
}

func waitForJob(t *testing.T, j *job) JobSummary {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		s := j.summary()
		if s.State != "running" && s.InProgress == 0 {
			j.mu.Lock()
			busy := j.runnerDone != nil
			j.mu.Unlock()
			if !busy {
				return s
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("the upload didn't finish")
	return JobSummary{}
}

func resultOf(t *testing.T, j *job, n int) ItemResult {
	t.Helper()
	var r ItemResult
	var file any
	err := database().QueryRow("SELECT status, message, record_id, file FROM job_results WHERE job_id = ? AND n = ?", j.meta.ID, n).Scan(&r.Status, &r.Message, &r.RecordID, &file)
	if err != nil {
		t.Fatalf("row %d has no result: %v", n, err)
	}
	return r
}

func TestLoadCreatesEachRowOnce(t *testing.T) {
	fake, c := setupLoadTest(t)
	// "Lost" is created, but the answer is a 502: the toolkit must find it instead of creating it again.
	fake.loseAnswer["Lost"] = true
	fake.records[25000] = map[string]any{"form_id": testForm, "field_1_first": "Old", "field_1_last": "Record", "field_2": "1980-01-01", "field_3": "Soccer"}
	check := checkRows(t, c, csvOf(
		[]string{"Jane", "Doe", "2010-03-04", "football, soccer"},
		[]string{"Sam", "Lost", "2011-04-05", "Soccer"},
		[]string{"old", "record", "1980-01-01", "Soccer"}, // already in Apricot
		[]string{"Ana", "Silva", "2012-05-06", "Football"},
	), testMapping)
	if check.Ready != 4 {
		t.Fatalf("check: %+v", check)
	}
	j := startLoad(t, c, check)
	var spec string
	_ = database().QueryRow("SELECT spec FROM jobs WHERE id = ?", j.meta.ID).Scan(&spec)
	if strings.Contains(spec, "Jane") || strings.Contains(spec, "2010-03-04") {
		t.Fatal("the database must not hold row values")
	}
	j.start(0)
	s := waitForJob(t, j)
	if s.State != "done" {
		t.Fatalf("state %s (%v)", s.State, s.PauseMessage)
	}
	if s.Counts["created"] != 3 || s.Counts["already"] != 1 {
		t.Fatalf("counts %v", s.Counts)
	}
	if len(fake.records) != 4 {
		t.Fatalf("Apricot has %d records, want 4 (no duplicates)", len(fake.records))
	}
	if r := resultOf(t, j, 0); fake.records[r.RecordID]["field_3"] != "Football|Soccer" {
		t.Errorf("multi-select sent as %v", fake.records[r.RecordID]["field_3"])
	}
	if r := resultOf(t, j, 2); r.RecordID != 25000 {
		t.Errorf("the existing record should be named, got %d", r.RecordID)
	}
	// The results file: the customer's rows with record IDs.
	var buf bytes.Buffer
	if err := writeLoadResults(&buf, j); err != nil {
		t.Fatal(err)
	}
	out := buf.String()
	if !strings.Contains(out, "Apricot record ID") || !strings.Contains(out, ",25000,Already in Apricot,") || strings.Count(out, ",Created,") != 3 {
		t.Errorf("results file:\n%s", out)
	}
}

func TestLoadAfterCrashMidCreate(t *testing.T) {
	fake, c := setupLoadTest(t)
	j := startLoad(t, c, checkRows(t, c, csvOf([]string{"Jane", "Doe", "2010-03-04", "Football"}), testMapping))
	// A crash: the create was sent and Apricot made the record, but the toolkit stopped before it
	// saved "created".
	if err := j.logCreate(0, "send", 0); err != nil {
		t.Fatal(err)
	}
	fake.records[26500] = map[string]any{"form_id": testForm, "field_1_first": "Jane", "field_1_last": "Doe", "field_2": "2010-03-04", "field_3": "Football"}
	// Restart: everything is read again from the database.
	jobsMu.Lock()
	jobs = map[string]*job{}
	jobsMu.Unlock()
	loadJobs()
	j2 := getJob(j.meta.ID)
	j2.start(0)
	s := waitForJob(t, j2)
	if s.Counts["created"] != 1 || fake.posts != 0 {
		t.Fatalf("counts %v, creates sent %d: the record should be found, not created again", s.Counts, fake.posts)
	}
	if r := resultOf(t, j2, 0); r.RecordID != 26500 {
		t.Fatalf("record %d, want 26500", r.RecordID)
	}
}

func TestLoadStopsOnRepeatedRefusals(t *testing.T) {
	fake, c := setupLoadTest(t)
	var rows [][]string
	for i := 0; i < 12; i++ {
		rows = append(rows, []string{"P", fmt.Sprintf("Person%d", i), "2010-03-04", "Football"})
	}
	j := startLoad(t, c, checkRows(t, c, csvOf(rows...), testMapping))
	fake.mu.Lock()
	fake.refuse = true // the field's options changed in Apricot after the check
	fake.mu.Unlock()
	j.start(0)
	s := waitForJob(t, j)
	if s.State != "paused" || s.PausedReason == nil || *s.PausedReason != "repeated" {
		t.Fatalf("want a stop after repeated refusals, got %s %v", s.State, s.PausedReason)
	}
	if s.Counts["failed"] >= 12 || s.Counts["failed"] < repeatedFailureLimit {
		t.Fatalf("failed %d: should stop after about %d", s.Counts["failed"], repeatedFailureLimit)
	}
	if m := resultOf(t, j, 0).Message; !strings.Contains(m, "Sport: isn't one of the options") {
		t.Errorf("message %q", m)
	}
}

func TestCheckFindsProblems(t *testing.T) {
	_, c := setupLoadTest(t)
	check := checkRows(t, c, csvOf(
		[]string{"Jane", "Doe", "2010-03-04", "Football"},
		[]string{"Sam", "Lee", "", "Soccer"},            // required date missing
		[]string{"JANE", "doe", "2010-03-04", "Soccer"}, // the same person as row 2
		[]string{"Ana", "Silva", "2012-05-06", "Chess"},
		[]string{"", "", "", ""},
	), testMapping)
	if check.Ready != 1 || check.WithProblems != 2 || check.Duplicates != 1 || check.Empty != 1 {
		t.Fatalf("summary %+v", check)
	}
	found := map[string]bool{}
	for _, g := range check.Groups {
		found[g.Message] = true
	}
	for _, want := range []string{"Required, but empty.", "Isn't one of the options.", "Same record as an earlier row."} {
		if !found[want] {
			t.Errorf("no group %q in %+v", want, check.Groups)
		}
	}
	total, list, err := checkProblems(check.ID, nil, 0, 10)
	if err != nil || total != 3 {
		t.Fatalf("problems %d %v %v", total, list, err)
	}
	if list[1].SheetRow != 4 || list[1].DuplicateOf == nil || *list[1].DuplicateOf != 2 {
		t.Errorf("repeat: %+v", list[1])
	}
	chk, _ := loadCheck(check.ID)
	var buf bytes.Buffer
	if err := writeCheckReport(&buf, chk); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "Date of Birth: Required, but empty.") || !strings.Contains(buf.String(), ",Ready") {
		t.Errorf("report:\n%s", buf.String())
	}
	// Only the ready row becomes part of an upload.
	j := startLoad(t, c, check)
	if j.total != 1 {
		t.Errorf("upload has %d rows, want 1", j.total)
	}
}

func TestLoadRefusesChangedForm(t *testing.T) {
	_, c := setupLoadTest(t)
	check := checkRows(t, c, csvOf([]string{"Jane", "Doe", "2010-03-04", "Football"}), testMapping)
	database().Exec("UPDATE checks SET fields = REPLACE(fields, 'Soccer', 'Rugby') WHERE id = ?", check.ID)
	_, err := createLoadJob(c, "test-conn", LoadRequest{CheckID: check.ID})
	if err == nil || !strings.Contains(err.Error(), "changed") {
		t.Fatalf("want a refusal because the form changed, got %v", err)
	}
}

func TestCreateRefusalWords(t *testing.T) {
	fields := []FieldInfo{{ID: 2481, Label: "Attach Doc"}, {ID: 2475, Label: "Sport Preference"}}
	ae := &ApricotError{Status: 500, Problems: []APIProblem{
		{FieldID: 2481, Detail: "Error: Missing required field value for : Attach Doc"},
		{FieldID: 2475, Detail: "Error: 'Nope' Not a valid option"},
		{FieldID: 2479, Detail: "ValidationError: Not a valid Social Security Number"},
	}}
	got := createRefusal(ae, fields)
	for _, want := range []string{"Attach Doc is a required file field", "Sport Preference: isn't one of the options", "A field: Not a valid Social Security Number"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q should contain %q", got, want)
		}
	}
	if !outcomeUnknown(&ApricotError{Status: 502, Sent: true}) || outcomeUnknown(&ApricotError{Status: 500, Sent: true, Problems: ae.Problems}) {
		t.Error("a gateway error is unknown; Apricot's own error list is a refusal")
	}
	if outcomeUnknown(&ApricotError{Status: 429, Sent: false}) {
		t.Error("a 429 was never acted on")
	}
}

func TestImportSheet(t *testing.T) {
	setupLoadTest(t)
	read := func(name string, data []byte) (SheetInfo, [][]string) {
		t.Helper()
		info, err := importSheet(name, bytes.NewReader(data))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		sr, err := openSheet(info.ID)
		if err != nil {
			t.Fatal(err)
		}
		defer sr.Close()
		var rows [][]string
		_ = sr.each(func(n int, r []string) error { rows = append(rows, append([]string(nil), r...)); return nil })
		return info, rows
	}
	// Semicolons, a BOM, quotes with a delimiter and a line break inside.
	info, rows := read("a.csv", []byte("\ufeffName;City;Notes\nJosé;Paris;\"a; b\nc\"\nAnn;;x\n"))
	if info.Delimiter != ";" || info.RowCount != 2 || info.Columns[0] != "Name" || rows[0][2] != "a; b\nc" || rows[0][0] != "José" {
		t.Fatalf("semicolons: %+v %q", info, rows)
	}
	// Windows-1252 from an old system: é is 0xE9, the curly quote is 0x92.
	info, rows = read("b.csv", []byte("Name,Note\nJos\xe9,it\x92s\n"))
	if info.Encoding != "Windows-1252" || rows[0][0] != "José" || rows[0][1] != "it’s" {
		t.Fatalf("windows-1252: %+v %q", info, rows)
	}
	// UTF-16 with tabs, as Excel's "Unicode text" saves it.
	u := []byte{0xFF, 0xFE}
	for _, r := range "Name\tAge\r\nZoë\t7\r\n" {
		u = append(u, byte(r), byte(r>>8))
	}
	info, rows = read("c.txt", u)
	if info.Delimiter != "\t" || rows[0][0] != "Zoë" || rows[0][1] != "7" {
		t.Fatalf("utf-16: %+v %q", info, rows)
	}
	// A row with only one empty cell ("") stays a row, so the rows after it keep their numbers.
	info, rows = read("one.csv", []byte("ID\n1\n\"\"\n3\n"))
	if info.RowCount != 3 || len(rows) != 3 || rows[2][0] != "3" {
		t.Fatalf("one empty cell: %+v %q", info, rows)
	}
	// Empty and repeated headers get names.
	info, _ = read("d.csv", []byte("Name,,Name\n1,2,3\n"))
	if info.Columns[1] != "Column 2" || info.Columns[2] != "Name (2)" {
		t.Fatalf("headers %q", info.Columns)
	}
	if _, err := importSheet("e.xlsx", strings.NewReader("PK\x03\x04")); err == nil || !strings.Contains(err.Error(), "Excel") {
		t.Fatalf("an Excel file should be refused with help, got %v", err)
	}
	if _, err := importSheet("f.csv", strings.NewReader("Name\n")); err == nil {
		t.Fatal("a header with no rows should be refused")
	}
}

func TestMigrateJSONFiles(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("APRICOT_TOOLKIT_DATA", dir)
	resetDatabase()
	t.Cleanup(resetDatabase)
	conns := `{"connections":[{"id":"c1","name":"Sandbox","environment":"sandbox","orgId":"1000","userLabel":null,"clientIdHint":"abcd","createdAt":"2026-11-01T00:00:00.000Z","clientId":"client-abcd"}]}`
	servers := `[{"id":"s1","name":"Files","protocol":"sftp","host":"h","port":22,"username":"u","auth":"password","hostKey":null,"createdAt":"2026-11-01T00:00:00.000Z"}]`
	_ = os.WriteFile(filepath.Join(dir, "connections.json"), []byte(conns), 0o600)
	_ = os.WriteFile(filepath.Join(dir, "file-servers.json"), []byte(servers), 0o644)
	run := filepath.Join(dir, "runs", "2026-11-01-abcd1234")
	_ = os.MkdirAll(run, 0o755)
	_ = os.WriteFile(filepath.Join(run, "run.json"), []byte(`{"meta":{"id":"2026-11-01-abcd1234","createdAt":"2026-11-01T00:00:00.000Z","state":"done","connectionName":"Sandbox","environment":"sandbox"},
		"spec":{"connectionId":"c1","formId":9,"formName":"F","location":{"kind":"web"},"locationLabel":"x","fields":[{"id":20,"label":"Consent","imageOnly":false}],"replaceExisting":false,
		"items":[{"n":0,"path":"a.pdf","name":"a.pdf","size":1,"recordId":5,"recordLabel":"Jane","fieldId":20},{"n":1,"path":"b.pdf","name":"b.pdf","size":1,"recordId":6,"recordLabel":"Sam","fieldId":20}]}}`), 0o644)
	_ = os.WriteFile(filepath.Join(run, "results.jsonl"), []byte(`{"n":0,"status":"verified","at":"2026-11-01T00:01:00.000Z","file":{"filename":"a.pdf","size":1}}`+"\n"+`{"n":1,"stat`), 0o644)

	if l := listConnections(); len(l) != 1 || l[0].Name != "Sandbox" || *l[0].OrgID != "1000" {
		t.Fatalf("connections %+v", l)
	}
	if c := getConnection("c1"); c == nil || c.ClientID != "client-abcd" {
		t.Fatalf("connection %+v", c)
	}
	if s := listServers(); len(s) != 1 || s[0].Host != "h" {
		t.Fatalf("servers %+v", s)
	}
	jobsMu.Lock()
	jobs = map[string]*job{}
	jobsMu.Unlock()
	loadJobs()
	j := getJob("2026-11-01-abcd1234")
	if j == nil {
		t.Fatal("the upload wasn't migrated")
	}
	s := j.summary()
	if s.Total != 2 || s.Counts["verified"] != 1 {
		t.Fatalf("summary %+v", s)
	}
	_, items := j.items("all", 0, 10)
	if len(items) != 2 || items[0].Result == nil || items[0].Result.File.Filename != "a.pdf" || items[1].Result != nil || items[0].RecordLabel != "Jane" {
		t.Fatalf("items %+v", items)
	}
	for _, f := range []string{"connections.json.migrated", "file-servers.json.migrated", filepath.Join("runs", "2026-11-01-abcd1234.migrated", "run.json")} {
		if _, err := os.Stat(filepath.Join(dir, f)); err != nil {
			t.Errorf("%s should be kept as a backup: %v", f, err)
		}
	}
	// Later starts find nothing to migrate: no copies of the upload, nothing lost.
	for i := 0; i < 3; i++ {
		resetDatabase()
		if l := listConnections(); len(l) != 1 {
			t.Fatalf("after restart %d: %+v", i+1, l)
		}
		var n int
		_ = database().QueryRow("SELECT COUNT(*) FROM jobs").Scan(&n)
		if n != 1 {
			t.Fatalf("after restart %d there are %d jobs, want 1", i+1, n)
		}
	}
	// A database with copies from the faulty test build is repaired.
	_, _ = database().Exec(`INSERT INTO jobs (id, kind, created_at, meta, spec, total) VALUES ('2026-11-01-abcd1234.migrated', '', '', '{}', '{}', 0)`)
	resetDatabase()
	var n int
	_ = database().QueryRow("SELECT COUNT(*) FROM jobs").Scan(&n)
	if n != 1 {
		t.Fatalf("copies weren't removed: %d jobs", n)
	}
}

func TestRemovingAnUploadFreesSpace(t *testing.T) {
	_, c := setupLoadTest(t)
	var rows [][]string
	for i := 0; i < 3000; i++ {
		rows = append(rows, []string{"P", fmt.Sprintf("Person%d", i), "2010-02-30", "Football"}) // every date is bad: 3,000 problems saved
	}
	check := checkRows(t, c, csvOf(rows...), testMapping)
	var mode int
	_ = database().QueryRow("PRAGMA auto_vacuum").Scan(&mode)
	if mode != 2 {
		t.Fatalf("auto_vacuum is %d, want 2 (incremental)", mode)
	}
	pages := func() (n int) { _ = database().QueryRow("PRAGMA page_count").Scan(&n); return }
	before := pages()
	chk, _ := loadCheck(check.ID)
	removeSheet(chk.SheetID)
	compactDatabase()
	if after := pages(); after >= before {
		t.Fatalf("the database didn't shrink: %d pages before, %d after", before, after)
	}
}

func TestCheckFindsMissingFiles(t *testing.T) {
	_, c := setupLoadTest(t)
	dir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(dir, "2019"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "2019", "jane.pdf"), []byte("%PDF-1.4 a"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "sam.pdf"), []byte("%PDF-1.4 b"), 0o644)
	text := "First,Last,DOB,Sports,File\nJane,Doe,2010-03-04,Football,jane.pdf\nSam,Lee,2011-04-05,Soccer,sam.pdf\nAna,Silva,2012-05-06,Soccer,ana.pdf\n"
	sheet, err := importSheet("people.csv", strings.NewReader(text))
	if err != nil {
		t.Fatal(err)
	}
	m := testMapping
	m.Fields = append(append([]FieldMap{}, m.Fields...), FieldMap{FieldID: 5, Column: col(4)})
	// Without a location, the file field is a mapping problem.
	s, _ := startCheck(c, "test-conn", testForm, sheet.ID, m, nil, CheckFiles{})
	if len(s.MappingProblems) != 1 || !strings.Contains(s.MappingProblems[0].Message, "where the files are") {
		t.Fatalf("mapping problems %+v", s.MappingProblems)
	}
	s, err = startCheck(c, "test-conn", testForm, sheet.ID, m, nil, CheckFiles{Locations: []FileLocation{{Kind: "computer", Root: dir}}, Labels: []string{dir}, FileLocations: map[int]int{5: 0}})
	if err != nil {
		t.Fatal(err)
	}
	for s.State == "running" {
		time.Sleep(10 * time.Millisecond)
		s, _ = checkStatus(s.ID)
	}
	if s.Ready != 2 || s.WithProblems != 1 {
		t.Fatalf("summary %+v", s)
	}
	_, list, _ := checkProblems(s.ID, nil, 0, 10)
	if len(list) != 1 || list[0].SheetRow != 4 || list[0].Message != "Isn't in the location." {
		t.Fatalf("problems %+v", list)
	}
	j := startLoad(t, c, s)
	if p, ok := j.resolveFile(0, "jane.pdf"); !ok || p != "2019/jane.pdf" {
		t.Fatalf("the upload should find jane.pdf in 2019/ from the check's list, got %q %v", p, ok)
	}
	if j.spec.LocationLabel != dir {
		t.Errorf("location label %q", j.spec.LocationLabel)
	}
}

// Full paths in the CSV with a folder chosen: the Check used to accept any of them, and the upload then
// looked for the path inside the folder, so records were created without their files.
func TestFullPathsAreFoundInTheChosenFolder(t *testing.T) {
	_, c := setupLoadTest(t)
	dir := t.TempDir()
	for _, p := range []string{"2018/consent.pdf", "2019/consent.pdf", "2019/Jane.pdf"} {
		_ = os.MkdirAll(filepath.Join(dir, filepath.Dir(p)), 0o755)
		_ = os.WriteFile(filepath.Join(dir, p), []byte("%PDF-1.4 "+p), 0o644)
	}
	cases := []struct{ cell, want, problem string }{
		{filepath.Join(dir, "2019", "consent.pdf"), "2019/consent.pdf", ""},                    // inside the folder
		{strings.ToUpper(filepath.ToSlash(dir)) + "/2018/CONSENT.pdf", "2018/consent.pdf", ""}, // case doesn't matter
		// Outside the folder: never matched by name, it may be another person's file.
		{`C:\Exports\old\jane.pdf`, "", "Isn't in the location."},
		{"/somewhere/else/jane.pdf", "", "Isn't in the location."},
		{`\\server\share\jane.pdf`, "", "Isn't in the location."},
		{filepath.Join(dir, "2018", "jane.pdf"), "", "Isn't in the location."},          // inside, but another folder has it
		{"jane.pdf", "2019/Jane.pdf", ""},                                               // only a name: found in a subfolder
		{filepath.Join(dir, "2019", "gone.pdf"), "", "Isn't in the location."},          // not there
		{filepath.Join(dir+"-other", "2019", "nope.pdf"), "", "Isn't in the location."}, // a folder whose name only starts the same
	}
	cases = append(cases, []struct{ cell, want, problem string }{
		{"/2019/consent.pdf", "2019/consent.pdf", ""},
		{`'` + filepath.Join(dir, "2018", "consent.pdf") + `'`, "2018/consent.pdf", ""}, // pasted with quotes
	}...)
	text := "First,Last,DOB,Sports,File\n"
	for i, k := range cases {
		text += fmt.Sprintf("Jane,Doe%d,2010-03-04,Football,%s\n", i, k.cell)
	}
	s := checkFiles(t, c, text, FileLocation{Kind: "computer", Root: dir})
	_, list, _ := checkProblems(s.ID, nil, 0, 100)
	got := map[int]string{}
	for _, p := range list {
		got[p.SheetRow-2] = p.Message
	}
	j := startLoad(t, c, s)
	for i, k := range cases {
		if !strings.HasPrefix(got[i], k.problem) || (k.problem == "") != (got[i] == "") {
			t.Errorf("%s: the Check says %q, want %q", k.cell, got[i], k.problem)
		}
		if k.want == "" {
			continue
		}
		// What the Check accepts, the upload can read.
		p, ok := j.resolveFile(0, k.cell)
		if !ok || p != k.want {
			t.Errorf("%s: found %q %v, want %q", k.cell, p, ok, k.want)
			continue
		}
		if b, _, err := readLocationFile(j.spec.Location, p); err != nil || string(b) != "%PDF-1.4 "+k.want {
			t.Errorf("%s: read %q %v", k.cell, b, err)
		}
	}
}

func TestFullPathsWithAWholeDriveChosen(t *testing.T) {
	for _, loc := range []FileLocation{{Kind: "server", Root: "/"}, {Kind: "server"}, {Kind: "computer", Root: `C:\`}} {
		idx := fileIndex{"0": {rootKey: rootOf(loc), "exports/a.pdf": "Exports/a.pdf", "name:a.pdf": "", "other/a.pdf": "other/a.pdf"}}
		cell := "/Exports/a.pdf"
		if loc.Kind == "computer" {
			cell = `C:\Exports\a.pdf`
		}
		if p, problem := idx.resolve(0, cell); p != "Exports/a.pdf" || problem != "" {
			t.Errorf("%+v: %q %q", loc, p, problem)
		}
	}
	refs := rowFileRefs(newConverter([]FieldInfo{{ID: 5, TypeID: 29, Active: true}}, LoadMapping{Fields: []FieldMap{{FieldID: 5, Column: col(0)}}}, time.Now()), []string{`"C:\Exports\a.pdf"`})
	if len(refs) != 1 || refs[0].Name != "a.pdf" {
		t.Errorf("name %+v", refs)
	}
}

// Files that are web links need no folder. A cell that isn't a link can't be uploaded, so the Check says so.
func TestCheckFindsCellsThatArentLinks(t *testing.T) {
	_, c := setupLoadTest(t)
	s := checkFiles(t, c, "First,Last,DOB,Sports,File\nJane,Doe,2010-03-04,Football,https://example.org/a.pdf\nSam,Lee,2011-04-05,Soccer,/files/b.pdf\nAna,Silva,2012-05-06,Soccer,c.pdf\nLi,Wong,2012-05-06,Soccer,\n", FileLocation{Kind: "web"})
	total, list, _ := checkProblems(s.ID, nil, 0, 10)
	if s.Ready != 2 || total != 2 || list[0].Message != "Isn't a web link." || list[0].SheetRow != 3 || list[1].SheetRow != 4 {
		t.Fatalf("ready %d, problems %+v", s.Ready, list)
	}
}

func TestJobSetupKeepsColumnsAndLocations(t *testing.T) {
	j := &job{spec: JobSpec{ConnectionID: "c", FormID: 7, FormName: "F", Kind: "",
		Locations:     []FileLocation{{Kind: "computer", Root: "/a"}, {Kind: "web"}},
		LocationLabel: "/a + the web links", Attach: []byte(`{"fileFieldId":5}`)}}
	s := j.setup()
	if s.Kind != "attach" || len(s.Locations) != 2 || s.Locations[0].Label != "/a" || s.Locations[1].Label != "the web links" || string(s.Attach) != `{"fileFieldId":5}` {
		t.Fatalf("attach setup: %+v", s)
	}
	j = &job{spec: JobSpec{FormID: 7, Kind: "load", Location: FileLocation{Kind: "web"},
		Load: &LoadSpec{SheetID: "gone", Columns: []string{"Name", "DOB"}, Mapping: LoadMapping{Fields: []FieldMap{{FieldID: 1, Column: ptr(1)}}}}}}
	s = j.setup()
	if s.Kind != "load" || s.Mode != "create" || len(s.Columns) != 2 || s.Mapping == nil || len(s.Locations) != 0 || s.SheetAvailable {
		t.Fatalf("load setup: %+v", s)
	}
}
