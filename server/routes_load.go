package main

// The local API for loading records from a spreadsheet (sheets.go, check.go, create.go).

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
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

func loadRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /download/{token}", serveDownload)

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
			FormID    int         `json:"formId"`
			SheetID   string      `json:"sheetId"`
			Mapping   LoadMapping `json:"mapping"`
			KeyFields []MatchKey  `json:"keyFields"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		return startCheck(c, cid, body.FormID, body.SheetID, body.Mapping, body.KeyFields)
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
		var body struct {
			LoadRequest
			RawLocation  map[string]any   `json:"location"`
			RawLocations []map[string]any `json:"locations"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		location := FileLocation{Kind: "web"} // no files: the location is never used
		if body.RawLocation != nil {
			if location, err = validLocation(body.RawLocation); err != nil {
				return nil, err
			}
		}
		var locations []FileLocation
		for _, raw := range body.RawLocations {
			l, err := validLocation(raw)
			if err != nil {
				return nil, err
			}
			locations = append(locations, l)
		}
		s, err := createLoadJob(c, cid, body.LoadRequest, location, locations)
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
