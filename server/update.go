package main

// Updating existing records from a spreadsheet: each row names its record by Apricot record ID.
// Verified on form 118 (2026-11-29):
//   - PUT /records/{id} changes only the fields it's sent. "" clears a field; null is ignored.
//   - form_id is required and must be a number; the wrong form gives a 500 QueryError.
//   - Required fields and the duplicate check are enforced on updates.
//   - A record that lacks a required file can't be changed at all until the file is uploaded
//     (the attachment endpoint still works), so a row's files go up before its values.
//   - Sending a value the record already has still changes its modified time, so unchanged rows
//     aren't sent.
// Updates are safe to send again (the same update twice gives the same record), so there's no
// create log. Before a record is changed, its old values are saved, for the restore file.

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

func (c *ApricotClient) updateRecord(id int, attrs map[string]any) error {
	_, err := c.request("PUT", fmt.Sprintf("/records/%d", id), requestOpts{json: map[string]any{"type": "records", "attributes": attrs}})
	return err
}

// sameStored: does the record already hold this value?
func sameStored(stored, want any) bool {
	s, w := strings.TrimSpace(stringify(stored)), strings.TrimSpace(stringify(want))
	if s == w {
		return true
	}
	if a, err1 := strconv.ParseFloat(s, 64); err1 == nil {
		if b, err2 := strconv.ParseFloat(w, 64); err2 == nil {
			return math.Abs(a-b) < 1e-9
		}
	}
	// Apricot shows an empty date or time as zeros.
	if w == "" && (s == "0000-00-00" || s == "00:00:00") {
		return true
	}
	return false
}

// ── Old values, for the restore file ──

func restoreDir() string {
	d := filepath.Join(dataDir(), "restore")
	_ = os.MkdirAll(d, 0o755)
	return d
}

func (j *job) restorePath() string { return filepath.Join(restoreDir(), j.meta.ID+".jsonl") }

type beforeEntry struct {
	N        int               `json:"n"`
	RecordID int               `json:"recordId"`
	Values   map[string]string `json:"values"`
}

// saveBefore keeps a record's values from before the toolkit changed it. Only the first entry of a
// row counts: a row tried again after an outage may already be changed.
func (j *job) saveBefore(n, recordID int, keys []string, attrs map[string]any) error {
	e := beforeEntry{N: n, RecordID: recordID, Values: map[string]string{}}
	for _, k := range keys {
		v := stringify(attrs[k])
		if v == "0000-00-00" || v == "00:00:00" {
			v = ""
		}
		e.Values[k] = v
	}
	b, _ := json.Marshal(e)
	j.mu.Lock()
	defer j.mu.Unlock()
	f, err := os.OpenFile(j.restorePath(), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	if _, err := f.Write(append(b, '\n')); err != nil {
		return err
	}
	return f.Sync()
}

// hasBefore: was this row already started by an earlier try? Read only when an update finds
// nothing to change, which is rare, so a scan of the file is fine.
func (j *job) hasBefore(n int) bool {
	f, err := os.Open(j.restorePath())
	if err != nil {
		return false
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1024*1024), 16*1024*1024)
	needle := fmt.Sprintf(`{"n":%d,`, n)
	for sc.Scan() {
		if strings.HasPrefix(sc.Text(), needle) {
			return true
		}
	}
	return false
}

// mappedKeys lists every attribute an update with this mapping can change, in form order.
func mappedKeys(fields []FieldInfo, m LoadMapping) []string {
	byID := map[int]FieldInfo{}
	for _, f := range fields {
		byID[f.ID] = f
	}
	var keys []string
	for _, fm := range m.Fields {
		f, ok := byID[fm.FieldID]
		if k, _ := fieldKind(f); !ok || k == "" || k == kindFile {
			continue
		}
		switch {
		case len(fm.Parts) > 0:
			var parts []string
			for p := range fm.Parts {
				parts = append(parts, p)
			}
			order := partsOf(f)
			sort.SliceStable(parts, func(a, b int) bool { return indexOf(order, parts[a]) < indexOf(order, parts[b]) })
			for _, p := range parts {
				keys = append(keys, fieldKey(f.ID, p))
			}
		case fieldKinds[f.TypeID] == kindName:
			for _, p := range nameParts {
				keys = append(keys, fieldKey(f.ID, p))
			}
		default:
			keys = append(keys, fieldKey(f.ID, ""))
		}
	}
	return keys
}

func indexOf(list []string, s string) int {
	for i, v := range list {
		if v == s {
			return i
		}
	}
	return len(list)
}

// keyLabel is the column header for an attribute in the restore file, for example "Name: first".
func keyLabel(fields []FieldInfo, key string) string {
	rest := strings.TrimPrefix(key, "field_")
	idPart, part, _ := strings.Cut(rest, "_")
	id, _ := strconv.Atoi(idPart)
	for _, f := range fields {
		if f.ID == id {
			if part != "" {
				return f.Label + ": " + part
			}
			return f.Label
		}
	}
	return key
}

// ── One row ──

func (j *job) processUpdate(item JobItem, row *loadRow) (ItemResult, error) {
	done := func(status, message string, recordID int) (ItemResult, error) {
		return ItemResult{N: item.N, Status: status, Message: message, RecordID: recordID, At: nowISO()}, nil
	}
	if row == nil {
		return done("failed", "This row can't be read from the toolkit's copy of the CSV file.", 0)
	}
	if row.Problem != "" {
		return done("failed", row.Problem, row.RecordID)
	}
	c, err := clientFor(j.spec.ConnectionID)
	if err != nil {
		return ItemResult{}, err
	}
	rec, err := c.getRecord(row.RecordID)
	if err != nil {
		return ItemResult{}, err
	}
	if rec == nil {
		return done("failed", "There's no record with this record ID, or this Apricot user can't see it.", row.RecordID)
	}
	if toInt(rec.Attributes["form_id"]) != j.spec.FormID {
		return done("failed", "This record is on another form.", row.RecordID)
	}
	changes := map[string]any{}
	for k, v := range row.Attrs {
		if !sameStored(rec.Attributes[k], v) {
			changes[k] = v
		}
	}
	if len(changes) > 0 || len(row.Files) > 0 {
		if err := j.saveBefore(item.N, row.RecordID, mappedKeys(j.spec.Load.Fields, j.spec.Load.Mapping), rec.Attributes); err != nil {
			return ItemResult{}, &systemicError{"The toolkit can't write to its data folder."}
		}
	}

	// Files first: a record missing a required file accepts no other change until it has one.
	var missing []string
	uploaded := 0
	for _, f := range row.Files {
		label := fmt.Sprintf("Field %d", f.FieldID)
		imageOnly := false
		for _, jf := range j.spec.Fields {
			if jf.ID == f.FieldID {
				label, imageOnly = jf.Label, jf.ImageOnly
			}
		}
		existing := attachedFile(rec.Attributes, f.FieldID)
		if existing != nil && (sameFile(existing, f.Name, nil) || !j.spec.ReplaceExisting) {
			continue // the record already has this file, or a file that isn't to be replaced
		}
		fail := func(msg string) { missing = append(missing, fmt.Sprintf("%s (%s): %s", label, f.Name, msg)) }
		if isBlockedFile(f.Name) {
			fail("program files like .exe can't be attached")
			continue
		}
		if imageOnly && !isImageFile(f.Name) {
			fail("this is an image field, so only images can go in it")
			continue
		}
		loc, li := j.spec.Location, 0
		if i, ok := j.spec.Load.FileLocations[f.FieldID]; ok && i >= 0 && i < len(j.spec.Locations) {
			loc, li = j.spec.Locations[i], i
		}
		found, ok := j.resolveFile(li, f.Path)
		if !ok {
			fail("the file isn't in the location, or several folders have a file with this name")
			continue
		}
		f.Path = found
		status, msg, _, err := j.sendFile(c, row.RecordID, f.FieldID, loc, f.Path, f.Name)
		if err != nil {
			return ItemResult{}, err
		}
		if status != "verified" {
			if msg == "" {
				msg = "it didn't upload"
			}
			fail(strings.TrimSuffix(strings.ToLower(msg[:1])+msg[1:], "."))
			continue
		}
		uploaded++
	}

	if len(changes) > 0 {
		changes["form_id"] = j.spec.FormID
		// A Tier 2 record needs its parent on every update (documented), as a number.
		if p := toInt(rec.Attributes["parent_id"]); p > 0 {
			changes["parent_id"] = p
		}
		if err := c.updateRecord(row.RecordID, changes); err != nil {
			var ae *ApricotError
			// A reply with Apricot's own error list means Apricot looked at the change and refused it.
			if errors.As(err, &ae) && len(ae.Problems) > 0 && ae.Status >= 400 && ae.Status <= 500 {
				msg := strings.Replace(createRefusal(ae, j.spec.Load.Fields), "Apricot refused the record.", "Apricot refused the change.", 1)
				if reRequiredFile.MatchString(ae.Detail) || anyProblem(ae, reRequiredFile) {
					msg = "Apricot refused the change: this record has no file in a required file field, and Apricot accepts no change until it has one. Add the file to the record, or include it in the CSV file."
				}
				return done("failed", msg, row.RecordID)
			}
			if errors.As(err, &ae) && ae.Status == 404 {
				return done("failed", "There's no record with this record ID, or this Apricot user can't see it.", row.RecordID)
			}
			systemic, msg, _ := classify(err)
			if systemic {
				return ItemResult{}, &systemicError{msg}
			}
			return done("failed", msg, row.RecordID)
		}
	}
	switch {
	case len(missing) > 0 && (len(changes) > 0 || uploaded > 0):
		return done("files_missing", "The record was updated, but some files aren't on it: "+strings.Join(missing, "; ")+".", row.RecordID)
	case len(missing) > 0:
		return done("failed", "Some files aren't on the record: "+strings.Join(missing, "; ")+".", row.RecordID)
	case len(changes) > 0 || uploaded > 0:
		return done("updated", "", row.RecordID)
	case j.hasBefore(item.N):
		// An earlier try changed the record, and its answer was lost.
		return done("updated", "", row.RecordID)
	}
	return done("unchanged", "", row.RecordID)
}

func anyProblem(ae *ApricotError, re interface{ MatchString(string) bool }) bool {
	for _, p := range ae.Problems {
		if re.MatchString(p.Detail) {
			return true
		}
	}
	return false
}

// writeRestoreFile: each changed record's values from before the upload, as a spreadsheet that can
// be loaded back with Update (with "clear empty cells" on) to undo the upload.
func writeRestoreFile(w io.Writer, j *job) error {
	keys := mappedKeys(j.spec.Load.Fields, j.spec.Load.Mapping)
	header := []string{"Record ID"}
	for _, k := range keys {
		header = append(header, keyLabel(j.spec.Load.Fields, k))
	}
	cw := startCSV(w, header)
	f, err := os.Open(j.restorePath())
	if err != nil {
		cw.Flush()
		return cw.Error() // nothing was changed
	}
	defer f.Close()
	// Only records the upload actually changed: a row whose update was refused kept its values.
	changed := map[int]bool{}
	rows, err := database().Query("SELECT n FROM job_results WHERE job_id = ? AND status IN ('updated', 'files_missing')", j.meta.ID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var n int
		if rows.Scan(&n) == nil {
			changed[n] = true
		}
	}
	rows.Close()
	seen := map[int]bool{}
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1024*1024), 16*1024*1024)
	for sc.Scan() {
		var e beforeEntry
		if json.Unmarshal(sc.Bytes(), &e) != nil || seen[e.N] || !changed[e.N] {
			continue
		}
		seen[e.N] = true
		row := []string{strconv.Itoa(e.RecordID)}
		for _, k := range keys {
			row = append(row, e.Values[k])
		}
		if err := cw.Write(row); err != nil {
			return err
		}
	}
	cw.Flush()
	return cw.Error()
}
