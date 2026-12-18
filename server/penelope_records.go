package main

// ALPHA: Penelope's record types (Individual, Case, Service File, …), the parents of its documents.
// Penelope has no Tier 1 forms: these are built-in screens with a set of fields each, plus the agency's own
// ("User Defined"). The data-field picker of the document builder lists them by section; the toolkit reads
// that list. Only Individual is translated so far.
//
// For each record type the admin either makes an Apricot Tier 1 form from Penelope's fields (a design,
// created through the Forms canvas), or picks a form already in Apricot. Documents completed for that
// record type then go under that form.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"golang.org/x/net/html"
)

// penelopeRecordSources: the data-field picker's source for each record type the toolkit reads.
var penelopeRecordSources = map[string]int{"Individual": 1}

type PenelopeRecordField struct {
	// The picker's value ("10079_10"): stable, for moving data later.
	Key   string `json:"key"`
	Name  string `json:"name"`
	Group string `json:"group"`
}

type PenelopeRecord struct {
	Name   string                `json:"name"`
	Fields []PenelopeRecordField `json:"fields"`
	ReadAt string                `json:"readAt"`
}

// PenelopeRecordStatus is a record type and what the toolkit has of it for one Apricot connection.
type PenelopeRecordStatus struct {
	Name   string          `json:"name"`
	Record *PenelopeRecord `json:"record"`
	// The Tier 1 design made from Penelope's fields, if any.
	DesignID string `json:"designId"`
	// Forms created in Apricot from that design.
	Made []FormDesignMade `json:"made"`
	// A form already in Apricot picked for this record type, in this connection (0: none).
	FormID int `json:"formId"`
}

// parseRecordFields reads the picker's field list: options grouped by section (Profile, Main Address, …).
func parseRecordFields(page string) []PenelopeRecordField {
	root := parseHTML(scriptless(page))
	out := []PenelopeRecordField{}
	for _, g := range findAll(root, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "optgroup" }) {
		group := attr(g, "label")
		for _, o := range findAll(g, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "option" }) {
			if v := attr(o, "value"); v != "" {
				out = append(out, PenelopeRecordField{Key: v, Name: textOf(o), Group: group})
			}
		}
	}
	return out
}

func readPenelopeRecord(s *penelopeSession, name string) (*PenelopeRecord, error) {
	source, ok := penelopeRecordSources[name]
	if !ok {
		return nil, httpErr(400, "The toolkit doesn't read Penelope's "+name+" records yet.")
	}
	page, err := s.get(fmt.Sprintf("ajaxDataQueryInputTable&kDocDataQueryApplicID=%d&kPartQuesTypeID=10", source), anyDocument(s))
	if err != nil {
		return nil, err
	}
	fields := parseRecordFields(page)
	if len(fields) == 0 {
		return nil, httpErr(502, "Penelope didn't list the "+name+" fields.")
	}
	return &PenelopeRecord{Name: name, Fields: fields, ReadAt: nowISO()}, nil
}

// anyDocument is a document for the Referer: the picker opens inside a document's page.
func anyDocument(s *penelopeSession) int {
	penelopeMu.Lock()
	defer penelopeMu.Unlock()
	best := 0
	for id := range s.docs {
		if best == 0 || id < best {
			best = id
		}
	}
	return best
}

func saveRecord(site string, r *PenelopeRecord) error {
	b, err := json.Marshal(r)
	if err != nil {
		return err
	}
	_, err = database().Exec(`INSERT INTO penelope_records (site, record, data) VALUES (?, ?, ?)
		ON CONFLICT (site, record) DO UPDATE SET data = excluded.data`, site, r.Name, string(b))
	return err
}

func setRecordDesign(site, record, designID string) error {
	tx, err := database().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`UPDATE penelope_records SET design_id = ? WHERE site = ? AND record = ?`, designID, site, record)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpErr(404, "Read the "+record+" fields from Penelope first.")
	}
	// Kept off the Forms page, like the documents' designs.
	if designID != "" {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO penelope_designs (design_id, site, doc_id, role) VALUES (?, ?, 0, 'record')`, designID, site); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func setRecordForm(site, record, connectionID string, formID int) error {
	if formID <= 0 {
		_, err := database().Exec(`DELETE FROM penelope_record_forms WHERE site = ? AND record = ? AND connection_id = ?`, site, record, connectionID)
		return err
	}
	_, err := database().Exec(`INSERT INTO penelope_record_forms (site, record, connection_id, form_id) VALUES (?, ?, ?, ?)
		ON CONFLICT (site, record, connection_id) DO UPDATE SET form_id = excluded.form_id`, site, record, connectionID, formID)
	return err
}

// penelopeRecords lists the record types the toolkit translates, for one connection.
func penelopeRecords(site, connectionID string) ([]PenelopeRecordStatus, error) {
	made, err := madeFrom()
	if err != nil {
		return nil, err
	}
	out := []PenelopeRecordStatus{}
	for name := range penelopeRecordSources {
		st := PenelopeRecordStatus{Name: name, Made: []FormDesignMade{}}
		var data, design string
		err := database().QueryRow(`SELECT data, design_id FROM penelope_records WHERE site = ? AND record = ?`, site, name).Scan(&data, &design)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if data != "" {
			var r PenelopeRecord
			if json.Unmarshal([]byte(data), &r) == nil {
				st.Record = &r
			}
		}
		st.DesignID = design
		if design != "" {
			if _, err := getDesign(design); err != nil {
				st.DesignID = "" // deleted
			} else if m := made[design]; m != nil {
				st.Made = m
			}
		}
		_ = database().QueryRow(`SELECT form_id FROM penelope_record_forms WHERE site = ? AND record = ? AND connection_id = ?`, site, name, connectionID).Scan(&st.FormID)
		out = append(out, st)
	}
	return out, nil
}

func penelopeRecordRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/penelope/records", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return penelopeRecords(r.URL.Query().Get("site"), r.URL.Query().Get("connectionId"))
	}))
	mux.HandleFunc("POST /api/penelope/records/{name}/read", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		s, err := currentPenelope()
		if err != nil {
			return nil, err
		}
		rec, err := readPenelopeRecord(s, r.PathValue("name"))
		if err != nil {
			return nil, err
		}
		if err := saveRecord(s.Site, rec); err != nil {
			return nil, err
		}
		return rec, nil
	}))
	mux.HandleFunc("PUT /api/penelope/records/{name}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			Site         string `json:"site"`
			ConnectionID string `json:"connectionId"`
			// Set one or the other.
			DesignID *string `json:"designId"`
			FormID   *int    `json:"formId"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		name := r.PathValue("name")
		if body.DesignID != nil {
			if err := setRecordDesign(body.Site, name, strings.TrimSpace(*body.DesignID)); err != nil {
				return nil, err
			}
		}
		if body.FormID != nil {
			if err := setRecordForm(body.Site, name, body.ConnectionID, *body.FormID); err != nil {
				return nil, err
			}
		}
		return penelopeRecords(body.Site, body.ConnectionID)
	}))
}
