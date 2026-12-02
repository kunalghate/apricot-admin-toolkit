package main

// The local API for loading records from a spreadsheet (sheets.go, check.go, create.go).

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Program is an Apricot program the API user can put records in.
type Program struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

func (c *ApricotClient) userPrograms(formID int) ([]Program, error) {
	body, err := c.request("GET", fmt.Sprintf("/forms/%d/userPrograms", formID), requestOpts{})
	if err != nil {
		return nil, err
	}
	out := []Program{}
	for _, p := range dataArray(body) {
		a := attrsOf(p)
		if isZeroOrFalse(a["active"]) {
			continue
		}
		out = append(out, Program{ID: resourceID(p), Name: stringify(a["name"])})
	}
	return out, nil
}

// RowPreview is one row as Apricot will get it, for the record preview while mapping.
type RowPreview struct {
	SheetRow int            `json:"sheetRow"`
	Attrs    map[string]any `json:"attrs"`
	Problems []ValueProblem `json:"problems"`
}

// ── One-time download links ──
// The page's API calls need the x-toolkit header, which a plain link can't send. A big file (the
// results of a million rows) has to stream straight to disk instead of through the page's memory,
// so the page asks for a link that works once, for a minute.

type download struct {
	name    string
	expires time.Time
	write   func(w http.ResponseWriter) error
}

var (
	downloadsMu sync.Mutex
	downloads   = map[string]download{}
)

func newDownload(name string, write func(w http.ResponseWriter) error) string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	token := hex.EncodeToString(b)
	downloadsMu.Lock()
	defer downloadsMu.Unlock()
	for t, d := range downloads {
		if time.Now().After(d.expires) {
			delete(downloads, t)
		}
	}
	downloads[token] = download{name: name, expires: time.Now().Add(time.Minute), write: write}
	return token
}

func serveDownload(w http.ResponseWriter, r *http.Request) {
	p := port()
	if r.Host != fmt.Sprintf("localhost:%d", p) && r.Host != fmt.Sprintf("127.0.0.1:%d", p) && r.Host != fmt.Sprintf("[::1]:%d", p) {
		http.Error(w, "Forbidden host", http.StatusForbidden)
		return
	}
	downloadsMu.Lock()
	d, ok := downloads[r.PathValue("token")]
	delete(downloads, r.PathValue("token"))
	downloadsMu.Unlock()
	if !ok || time.Now().After(d.expires) {
		http.Error(w, "This download link has expired. Go back and download again.", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+url.PathEscape(d.name))
	w.Header().Set("Cache-Control", "no-store")
	if err := d.write(w); err != nil {
		fmt.Println("  A download stopped:", err)
	}
}

// Section is a part of a form, as the Form Designer shows it.
type Section struct {
	ID    int    `json:"id"`
	Name  string `json:"name"`
	Order int    `json:"order"`
}

func (c *ApricotClient) sections(formID int) ([]Section, error) {
	body, err := c.request("GET", fmt.Sprintf("/forms/%d", formID), requestOpts{query: url.Values{"include": {"all"}}})
	if err != nil {
		return nil, err
	}
	out := []Section{}
	list, _ := attrsOf(firstResource(body))["sections"].([]any)
	for _, x := range list {
		m, _ := x.(map[string]any)
		if m == nil {
			continue
		}
		name := stringify(m["name"])
		if name == "" {
			name = stringify(m["label"])
		}
		out = append(out, Section{ID: toInt(m["id"]), Name: name, Order: toInt(m["sort_order"])})
	}
	sort.SliceStable(out, func(a, b int) bool { return out[a].Order < out[b].Order })
	return out, nil
}

// ColumnValue is one distinct value of a column, and how many rows have it.
type ColumnValue struct {
	Value string `json:"value"`
	Rows  int    `json:"rows"`
}

const maxDistinct = 300

// columnValues counts the distinct values of a column (each answer separately when sep is set).
// Values are compared without case and spaces, the way option matching compares them.
func columnValues(sheetID string, column int, sep string, empty map[string]bool) ([]ColumnValue, int, error) {
	sr, err := openSheet(sheetID)
	if err != nil {
		return nil, 0, err
	}
	defer sr.Close()
	counts := map[string]*ColumnValue{}
	distinct := 0
	add := func(v string) {
		v = strings.TrimSpace(v)
		if v == "" || empty[strings.ToLower(v)] {
			return
		}
		k := looseKey(v)
		if k == "" {
			k = v
		}
		if c, ok := counts[k]; ok {
			c.Rows++
			return
		}
		distinct++
		if len(counts) < maxDistinct*10 {
			counts[k] = &ColumnValue{Value: v, Rows: 1}
		}
	}
	err = sr.each(func(n int, row []string) error {
		if column >= len(row) {
			return nil
		}
		cell := row[column]
		if sep == "" {
			add(cell)
			return nil
		}
		if sep == "\n" {
			for _, p := range strings.FieldsFunc(cell, func(r rune) bool { return r == '\n' || r == '\r' }) {
				add(p)
			}
			return nil
		}
		for _, p := range strings.Split(cell, sep) {
			add(p)
		}
		return nil
	})
	if err != nil {
		return nil, 0, err
	}
	out := make([]ColumnValue, 0, len(counts))
	for _, c := range counts {
		out = append(out, *c)
	}
	sort.SliceStable(out, func(a, b int) bool {
		if out[a].Rows != out[b].Rows {
			return out[a].Rows > out[b].Rows
		}
		return out[a].Value < out[b].Value
	})
	if len(out) > maxDistinct {
		out = out[:maxDistinct]
	}
	return out, distinct, nil
}

func loadRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /download/{token}", serveDownload)

	// ALPHA: creating a form through the Form Designer's calls (alpha_forms.go).
	mux.HandleFunc("POST /api/c/{cid}/alpha/forms", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		var req AlphaFormRequest
		if err := decodeBody(r, &req); err != nil {
			return nil, err
		}
		return createFormAlpha(c, req)
	}))
	mux.HandleFunc("POST /api/c/{cid}/alpha/forms/definition", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		var req AlphaFormRequest
		if err := decodeBody(r, &req); err != nil {
			return nil, err
		}
		return alphaDefinition(c, req)
	}))
	// A form's fields with their GUIDs and types: what Auto Populate copies from (through a Link).
	mux.HandleFunc("GET /api/c/{cid}/alpha/forms/{fid}/fields", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		fid, err := pathInt(r, "fid")
		if err != nil {
			return nil, err
		}
		list, err := c.listAll(fmt.Sprintf("/forms/%d/fields", fid), nil)
		if err != nil {
			return nil, err
		}
		out := []map[string]any{}
		for _, f := range list {
			a := attrsOf(f)
			out = append(out, map[string]any{"id": resourceID(f), "guid": stringify(a["guid"]), "label": plainLabel(stringify(a["label"])), "type": toInt(a["field_type_id"])})
		}
		return out, nil
	}))
	// Live lists from the public API for settings that pick a user or a program.
	// A form as the API has it, for importing it into the designer: the form's settings, its sections and
	// its fields with their options and properties. Read-only.
	mux.HandleFunc("GET /api/c/{cid}/alpha/forms/{fid}/export", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		fid, err := pathInt(r, "fid")
		if err != nil {
			return nil, err
		}
		var form map[string]any
		forms, err := c.listAll("/forms", nil)
		if err != nil {
			return nil, err
		}
		for _, f := range forms {
			if resourceID(f) == fid {
				form = attrsOf(f)
			}
		}
		if form == nil {
			return nil, httpErr(404, fmt.Sprintf("Form %d isn't in this connection's organization.", fid))
		}
		sections, err := c.sections(fid)
		if err != nil {
			return nil, err
		}
		list, err := c.listAll(fmt.Sprintf("/forms/%d/fields", fid), nil)
		if err != nil {
			return nil, err
		}
		fields := []map[string]any{}
		for _, f := range list {
			a := attrsOf(f)
			a["id"] = resourceID(f)
			fields = append(fields, a)
		}
		resolveLinkedFieldGUIDs(c, fields)
		return map[string]any{"id": fid, "form": form, "sections": sections, "fields": fields}, nil
	}))
	mux.HandleFunc("GET /api/c/{cid}/alpha/users", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		list, err := c.listAll("/users", nil)
		if err != nil {
			return nil, err
		}
		out := []map[string]any{}
		for _, u := range list {
			a := attrsOf(u)
			if isZeroOrFalse(a["active"]) {
				continue
			}
			name := strings.TrimSpace(strings.Join(strings.Fields(stringify(a["name_first"])+" "+stringify(a["name_last"])), " "))
			out = append(out, map[string]any{"id": resourceID(u), "name": name, "username": stringify(a["username"]), "type": stringify(a["user_type"])})
		}
		return out, nil
	}))
	mux.HandleFunc("GET /api/c/{cid}/alpha/programs", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		list, err := c.listAll("/programs", nil)
		if err != nil {
			return nil, err
		}
		out := []map[string]any{}
		for _, p := range list {
			a := attrsOf(p)
			if isZeroOrFalse(a["active"]) {
				continue
			}
			out = append(out, map[string]any{"id": resourceID(p), "name": stringify(a["name"])})
		}
		return out, nil
	}))
	mux.HandleFunc("GET /api/alpha/catalog", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := loadCatalog()
		if err != nil {
			return nil, err
		}
		if c == nil {
			return map[string]any{"types": map[string]any{}}, nil
		}
		return c, nil
	}))
	// From the Apricot-tab script: the settings it learned, pasted into the toolkit.
	mux.HandleFunc("PUT /api/alpha/catalog", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var c AlphaCatalog
		if err := decodeBody(r, &c); err != nil {
			return nil, httpErr(400, "That isn't the field settings the script copied.")
		}
		if c.LearnedAt == "" {
			c.LearnedAt = nowISO()
		}
		return c, saveCatalog(c)
	}))
	mux.HandleFunc("POST /api/alpha/catalog/learn", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct{ Base, Cookie string }
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		c, steps, err := learnCatalog(body.Base, body.Cookie)
		if err != nil {
			return nil, err
		}
		return map[string]any{"catalog": c, "steps": steps}, nil
	}))
	mux.HandleFunc("GET /api/c/{cid}/alpha/forms/find", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		id, parent, ids := findFormByGUID(c, r.URL.Query().Get("guid"))
		return map[string]any{"formId": id, "parentId": parent, "fieldIds": ids}, nil
	}))

	mux.HandleFunc("GET /api/c/{cid}/forms/{fid}/sections", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		fid, err := pathInt(r, "fid")
		if err != nil {
			return nil, err
		}
		return c.sections(fid)
	}))

	// The distinct values of one column, for matching them to a field's options.
	mux.HandleFunc("POST /api/sheets/{id}/values", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			Column      int      `json:"column"`
			Separator   string   `json:"separator"`
			EmptyValues []string `json:"emptyValues"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		empty := map[string]bool{}
		for _, v := range body.EmptyValues {
			empty[strings.ToLower(strings.TrimSpace(v))] = true
		}
		values, distinct, err := columnValues(r.PathValue("id"), body.Column, body.Separator, empty)
		if err != nil {
			return nil, err
		}
		return map[string]any{"values": values, "distinct": distinct}, nil
	}))

	// The page sends the picked file as the request body. The toolkit keeps its own CSV copy.
	mux.HandleFunc("POST /api/sheets", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		name := r.URL.Query().Get("name")
		if name == "" {
			name = "spreadsheet.csv"
		}
		info, err := importSheet(name, r.Body)
		if err != nil {
			return nil, err
		}
		return created{info}, nil
	}))

	mux.HandleFunc("GET /api/sheets/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		s, err := getSheet(r.PathValue("id"))
		if err != nil {
			return nil, err
		}
		sr, err := openSheet(s.ID)
		if err != nil {
			return nil, err
		}
		defer sr.Close()
		_ = sr.each(func(n int, row []string) error {
			if n >= 50 {
				return errStop
			}
			s.Sample = append(s.Sample, append([]string(nil), row...))
			return nil
		})
		return s, nil
	}))

	mux.HandleFunc("GET /api/c/{cid}/forms/{fid}/programs", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		fid, err := pathInt(r, "fid")
		if err != nil {
			return nil, err
		}
		return c.userPrograms(fid)
	}))

	// Some rows as Apricot will get them, with the current mapping. Nothing is saved or sent.
	mux.HandleFunc("POST /api/c/{cid}/load/preview", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		var body struct {
			FormID  int         `json:"formId"`
			SheetID string      `json:"sheetId"`
			Mapping LoadMapping `json:"mapping"`
			Rows    []int       `json:"rows"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		if len(body.Rows) > 50 {
			return nil, httpErr(400, "Ask for at most 50 rows at a time.")
		}
		fields, err := c.fields(body.FormID)
		if err != nil {
			return nil, err
		}
		want := map[int]bool{}
		last := -1
		for _, n := range body.Rows {
			want[n] = true
			if n > last {
				last = n
			}
		}
		sr, err := openSheet(body.SheetID)
		if err != nil {
			return nil, err
		}
		defer sr.Close()
		conv := newConverter(fields, body.Mapping, time.Now())
		out := []RowPreview{}
		_ = sr.each(func(n int, row []string) error {
			if n > last {
				return errStop
			}
			if want[n] {
				attrs, problems := conv.convertRow(row)
				problems = append(problems, conv.fileProblems(row)...)
				if problems == nil {
					problems = []ValueProblem{}
				}
				out = append(out, RowPreview{SheetRow: sheetRowNumber(n), Attrs: attrs, Problems: problems})
			}
			return nil
		})
		return out, nil
	}))

	// Check every row, in the background. The page follows it with GET /api/checks/{id}.
	mux.HandleFunc("POST /api/c/{cid}/load/check", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		cid := r.PathValue("cid")
		c, err := clientFor(cid)
		if err != nil {
			return nil, err
		}
		var body struct {
			FormID         int              `json:"formId"`
			SheetID        string           `json:"sheetId"`
			Mapping        LoadMapping      `json:"mapping"`
			KeyFields      []MatchKey       `json:"keyFields"`
			Locations      []map[string]any `json:"locations"`
			LocationLabels []string         `json:"locationLabels"`
			FileLocations  map[int]int      `json:"fileLocations"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		files := CheckFiles{Labels: body.LocationLabels, FileLocations: body.FileLocations}
		for _, raw := range body.Locations {
			l, err := validLocation(raw)
			if err != nil {
				return nil, err
			}
			files.Locations = append(files.Locations, l)
		}
		return startCheck(c, cid, body.FormID, body.SheetID, body.Mapping, body.KeyFields, files)
	}))

	mux.HandleFunc("GET /api/checks/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return checkStatus(r.PathValue("id"))
	}))

	mux.HandleFunc("GET /api/checks/{id}/problems", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		q := r.URL.Query()
		offset, _ := strconv.Atoi(q.Get("offset"))
		limit, _ := strconv.Atoi(q.Get("limit"))
		if limit <= 0 || limit > 500 {
			limit = 100
		}
		var field *int
		if f, err := strconv.Atoi(q.Get("fieldId")); err == nil {
			field = &f
		}
		total, list, err := checkProblems(r.PathValue("id"), field, offset, limit)
		if err != nil {
			return nil, err
		}
		return map[string]any{"total": total, "problems": list}, nil
	}))

	// The customer's spreadsheet with a "Problems" column, to fix rows in Excel.
	mux.HandleFunc("POST /api/checks/{id}/report", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		chk, err := loadCheck(r.PathValue("id"))
		if err != nil {
			return nil, err
		}
		sheet, err := getSheet(chk.SheetID)
		if err != nil {
			return nil, err
		}
		name := strings.TrimSuffix(sheet.Name, ".csv") + " - check.csv"
		token := newDownload(name, func(w http.ResponseWriter) error { return writeCheckReport(w, chk) })
		return map[string]string{"url": "/download/" + token}, nil
	}))

	// Start a record upload from a finished check.
	mux.HandleFunc("POST /api/c/{cid}/load", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		cid := r.PathValue("cid")
		c, err := clientFor(cid)
		if err != nil {
			return nil, err
		}
		var body LoadRequest
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		s, err := createLoadJob(c, cid, body)
		if err != nil {
			return nil, err
		}
		return created{s}, nil
	}))

	// Updating: each changed record's values from before the upload, to undo it.
	mux.HandleFunc("POST /api/runs/{id}/restore", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j := getJob(r.PathValue("id"))
		if j == nil || j.spec.Kind != "load" || !j.spec.Load.Mapping.updating() {
			return nil, httpErr(404, "This upload no longer exists.")
		}
		name := strings.TrimSuffix(j.spec.Load.SheetName, ".csv") + " - values before the update.csv"
		token := newDownload(name, func(w http.ResponseWriter) error { return writeRestoreFile(w, j) })
		return map[string]string{"url": "/download/" + token}, nil
	}))

	// The customer's spreadsheet with "Apricot record ID", "Status" and "Details" columns.
	mux.HandleFunc("POST /api/runs/{id}/results", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j := getJob(r.PathValue("id"))
		if j == nil || j.spec.Kind != "load" {
			return nil, httpErr(404, "This upload no longer exists.")
		}
		name := strings.TrimSuffix(j.spec.Load.SheetName, ".csv") + " - with record IDs.csv"
		token := newDownload(name, func(w http.ResponseWriter) error { return writeLoadResults(w, j) })
		return map[string]string{"url": "/download/" + token}, nil
	}))
}

// resolveLinkedFieldGUIDs: Auto Populate fields saved by older versions of Apricot name the field they
// copy only by ID (linked_field_id). The designer page works with its GUID, so it's looked up on the
// form the Link points at and added as linked_field_guid.
func resolveLinkedFieldGUIDs(c *ApricotClient, fields []map[string]any) {
	prop := func(f map[string]any, name string) (map[string]any, string) {
		list, _ := f["field_properties"].([]any)
		for _, x := range list {
			if p, ok := x.(map[string]any); ok && p["type"] == name {
				return p, stringify(p["value"])
			}
		}
		return nil, ""
	}
	byGUID := map[string]map[string]any{}
	for _, f := range fields {
		byGUID[stringify(f["guid"])] = f
	}
	cache := map[string]map[int]string{}
	for _, f := range fields {
		if toInt(f["field_type_id"]) != 64 {
			continue
		}
		p, guid := prop(f, "linked_field_guid")
		_, id := prop(f, "linked_field_id")
		_, via := prop(f, "linking_field_guid")
		link := byGUID[via]
		if guid != "" || id == "" || link == nil || toInt(link["field_type_id"]) != 38 {
			continue
		}
		_, form := prop(link, "link_to")
		if _, ok := cache[form]; !ok && form != "" {
			ids := map[int]string{}
			if list, err := c.listAll("/forms/"+form+"/fields", nil); err == nil {
				for _, x := range list {
					ids[resourceID(x)] = stringify(attrsOf(x)["guid"])
				}
			}
			cache[form] = ids
		}
		n, _ := strconv.Atoi(id)
		if g := cache[form][n]; g != "" {
			if p != nil {
				p["value"] = g
			} else {
				list, _ := f["field_properties"].([]any)
				f["field_properties"] = append(list, map[string]any{"type": "linked_field_guid", "value": g})
			}
		}
	}
}
