package main

// ALPHA: forms designed in the toolkit, kept for later. The page saves a design as it changes
// (the canvas, the fields and their settings, as one JSON value), and the Forms page lists them.
// Each time a design is created in Apricot, the form's ID is added to its list of forms.
//
// The design JSON belongs to the page (src/web/pages/alpha). The server reads only its name and
// counts its fields for the list.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
)

// FormDesignMade: a form created in Apricot from a design.
type FormDesignMade struct {
	ConnectionID   string `json:"connectionId"`
	ConnectionName string `json:"connectionName"`
	// The connection's organization, while the connection is in the toolkit.
	OrgID    string `json:"orgId"`
	FormID   int    `json:"formId"`
	FormGUID       string `json:"formGuid"`
	At             string `json:"at"`
}

type FormDesignSummary struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// The connection it was designed with: the forms, users and programs it points at are there.
	ConnectionID   string           `json:"connectionId"`
	ConnectionName string           `json:"connectionName"`
	FieldCount     int              `json:"fieldCount"`
	CreatedAt      string           `json:"createdAt"`
	UpdatedAt      string           `json:"updatedAt"`
	Made           []FormDesignMade `json:"made"`
}

type FormDesign struct {
	FormDesignSummary
	Design json.RawMessage `json:"design"`
}

// designFacts reads what the list shows from a design: its name and how many fields it has.
func designFacts(design json.RawMessage) (string, int, error) {
	var d struct {
		Name     string `json:"name"`
		Sections []struct {
			Rows [][]json.RawMessage `json:"rows"`
		} `json:"sections"`
	}
	if len(design) == 0 || design[0] != '{' || json.Unmarshal(design, &d) != nil {
		return "", 0, httpErr(400, "That isn't a form design.")
	}
	n := 0
	for _, s := range d.Sections {
		for _, r := range s.Rows {
			n += len(r)
		}
	}
	return d.Name, n, nil
}

const designColumns = `d.id, d.name, d.connection_id, COALESCE(c.name, ''), d.field_count, d.created_at, d.updated_at`

func scanDesign(row interface{ Scan(...any) error }, extra ...any) (FormDesignSummary, error) {
	var s FormDesignSummary
	err := row.Scan(append([]any{&s.ID, &s.Name, &s.ConnectionID, &s.ConnectionName, &s.FieldCount, &s.CreatedAt, &s.UpdatedAt}, extra...)...)
	s.Made = []FormDesignMade{}
	return s, err
}

// madeFrom lists the forms created from each design, oldest first.
func madeFrom(ids ...string) (map[string][]FormDesignMade, error) {
	out := map[string][]FormDesignMade{}
	q := "SELECT m.design_id, m.connection_id, m.connection_name, COALESCE(c.org_id, ''), m.form_id, m.form_guid, m.at FROM form_design_forms m LEFT JOIN connections c ON c.id = m.connection_id"
	args := []any{}
	if len(ids) == 1 {
		q += " WHERE m.design_id = ?"
		args = append(args, ids[0])
	}
	rows, err := database().Query(q+" ORDER BY m.at", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var m FormDesignMade
		if err := rows.Scan(&id, &m.ConnectionID, &m.ConnectionName, &m.OrgID, &m.FormID, &m.FormGUID, &m.At); err != nil {
			return nil, err
		}
		out[id] = append(out[id], m)
	}
	return out, rows.Err()
}

// listDesigns lists the Forms page's designs. Designs made from Penelope documents belong to the
// migration module and are left out.
func listDesigns() ([]FormDesignSummary, error) {
	rows, err := database().Query(`SELECT ` + designColumns + ` FROM form_designs d LEFT JOIN connections c ON c.id = d.connection_id
		WHERE d.id NOT IN (SELECT design_id FROM penelope_designs) ORDER BY d.updated_at DESC, d.rowid DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FormDesignSummary{}
	for rows.Next() {
		s, err := scanDesign(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	made, err := madeFrom()
	if err != nil {
		return nil, err
	}
	for i := range out {
		if m := made[out[i].ID]; m != nil {
			out[i].Made = m
		}
	}
	return out, nil
}

func getDesign(id string) (*FormDesign, error) {
	var design string
	s, err := scanDesign(database().QueryRow(`SELECT `+designColumns+`, d.design FROM form_designs d LEFT JOIN connections c ON c.id = d.connection_id WHERE d.id = ?`, id), &design)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpErr(404, "This form isn't saved in the toolkit. It may have been deleted.")
	}
	if err != nil {
		return nil, err
	}
	made, err := madeFrom(id)
	if err != nil {
		return nil, err
	}
	if m := made[id]; m != nil {
		s.Made = m
	}
	return &FormDesign{FormDesignSummary: s, Design: json.RawMessage(design)}, nil
}

// saveDesign adds a design (no id) or replaces one.
func saveDesign(id, connectionID string, design json.RawMessage) (*FormDesign, error) {
	name, fields, err := designFacts(design)
	if err != nil {
		return nil, err
	}
	now := nowISO()
	if id == "" {
		id = newID()
		_, err = database().Exec(`INSERT INTO form_designs (id, name, connection_id, field_count, design, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, name, connectionID, fields, string(design), now, now)
	} else {
		var res sql.Result
		res, err = database().Exec(`UPDATE form_designs SET name = ?, field_count = ?, design = ?, updated_at = ? WHERE id = ?`, name, fields, string(design), now, id)
		if err == nil {
			if n, _ := res.RowsAffected(); n == 0 {
				return nil, httpErr(404, "This form isn't saved in the toolkit. It may have been deleted.")
			}
		}
	}
	if err != nil {
		return nil, err
	}
	return getDesign(id)
}

// copyDesign saves a copy under a new name. The forms made from the original stay with it. Field
// GUIDs are copied as they are: the page gives every field a new GUID each time it creates a form.
func copyDesign(id string) (*FormDesign, error) {
	d, err := getDesign(id)
	if err != nil {
		return nil, err
	}
	var m map[string]any
	if err := json.Unmarshal(d.Design, &m); err != nil {
		return nil, err
	}
	m["name"] = "Copy of " + d.Name
	if d.Name == "" {
		m["name"] = ""
	}
	b, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	return saveDesign("", d.ConnectionID, b)
}

func deleteDesign(id string) error {
	_, err := database().Exec(`DELETE FROM form_designs WHERE id = ?`, id)
	return err
}

// addMade records a form created in Apricot from a design. Once per form.
func addMade(id, connectionID string, formID int, formGUID string) (*FormDesign, error) {
	if _, err := getDesign(id); err != nil {
		return nil, err
	}
	conn := getConnection(connectionID)
	if conn == nil {
		return nil, httpErr(404, "That connection isn't in the toolkit.")
	}
	var seen int
	_ = database().QueryRow(`SELECT COUNT(*) FROM form_design_forms WHERE design_id = ? AND connection_id = ? AND form_id = ?`, id, connectionID, formID).Scan(&seen)
	if seen == 0 {
		if _, err := database().Exec(`INSERT INTO form_design_forms (design_id, connection_id, connection_name, environment, form_id, form_guid, at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, connectionID, conn.Name, "", formID, formGUID, nowISO()); err != nil {
			return nil, err
		}
	}
	return getDesign(id)
}

func designRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/alpha/designs", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return listDesigns()
	}))
	mux.HandleFunc("GET /api/alpha/designs/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return getDesign(r.PathValue("id"))
	}))
	mux.HandleFunc("POST /api/alpha/designs", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			ConnectionID string          `json:"connectionId"`
			Design       json.RawMessage `json:"design"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		d, err := saveDesign("", body.ConnectionID, body.Design)
		if err != nil {
			return nil, err
		}
		return created{d}, nil
	}))
	mux.HandleFunc("PUT /api/alpha/designs/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			Design json.RawMessage `json:"design"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		return saveDesign(r.PathValue("id"), "", body.Design)
	}))
	mux.HandleFunc("POST /api/alpha/designs/{id}/copy", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		d, err := copyDesign(r.PathValue("id"))
		if err != nil {
			return nil, err
		}
		return created{d}, nil
	}))
	mux.HandleFunc("DELETE /api/alpha/designs/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return map[string]bool{"ok": true}, deleteDesign(r.PathValue("id"))
	}))
	mux.HandleFunc("POST /api/alpha/designs/{id}/made", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			ConnectionID string `json:"connectionId"`
			FormID       int    `json:"formId"`
			FormGUID     string `json:"formGuid"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		if body.FormID <= 0 {
			return nil, httpErr(400, "The request doesn't have the form's ID.")
		}
		return addMade(r.PathValue("id"), body.ConnectionID, body.FormID, body.FormGUID)
	}))
}
