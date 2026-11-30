package main

// Creating records from spreadsheet rows ("record uploads", job kind "load").
//
// Records created through the API can't be deleted through it, so the one rule that matters most:
// never create a row twice. A create whose answer is lost (timeout, crash, Apricot down) may still
// have made the record. So:
//   1. Before a create is sent, "send" is saved in create_events. After the answer, "created" and
//      the record ID.
//   2. A row with "send" but no "created" is looked up in Apricot by its key fields before anything
//      else. One match: that's the record. None: create it. More than one, or no key fields: mark it
//      "check in Apricot" and never create it automatically.
//   3. Apricot's own duplicate check (verified: it refuses a record when every duplicate-check field
//      matches, ignoring case) is a second safety net on forms that have one.
//
// Files go up after the record is created: the API's create-with-files request is broken
// (500 "Unexpected end of form", verified 2026-11-29).
//
// The row values come from the toolkit's copy of the spreadsheet (sheets.go), converted the same
// way the check converted them: the fields, mapping and day of the check are saved with the upload.

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// createRecord creates one record and returns its ID. It's sent once: see requestOpts.once.
func (c *ApricotClient) createRecord(formID int, programs []int, attrs map[string]any) (int, error) {
	a := map[string]any{"form_id": formID}
	for k, v := range attrs {
		a[k] = v
	}
	if len(programs) > 0 {
		a["programs"] = programs
	}
	body, err := c.request("POST", "/records", requestOpts{once: true, json: map[string]any{"type": "records", "attributes": a}})
	if err != nil {
		return 0, err
	}
	id := resourceID(firstResource(body))
	if id == 0 {
		// Apricot answered 2xx but sent no ID. The record may exist: treat it like a lost answer.
		return 0, &ApricotError{Status: 0, Detail: "no record ID in the reply", Msg: "Apricot didn't say which record it created.", Sent: true}
	}
	return id, nil
}

var (
	reDuplicate    = regexp.MustCompile(`(?i)failed duplicate check`)
	reQueryError   = regexp.MustCompile(`(?i)QueryError`)
	reRequiredFile = regexp.MustCompile(`(?i)Missing required field value for`)
	reRequiredVal  = regexp.MustCompile(`(?i)Missing (information|value) for (Required )?Field`)
	reBadOption    = regexp.MustCompile(`(?i)Not a valid option`)
	reErrorPrefix  = regexp.MustCompile(`^(?i)(BadRequest|ValidationError|Validation error|Error)\s*:\s*`)
)

func isDuplicateRefusal(ae *ApricotError) bool {
	if reDuplicate.MatchString(ae.Detail) {
		return true
	}
	for _, p := range ae.Problems {
		if reDuplicate.MatchString(p.Detail) {
			return true
		}
	}
	return false
}

// outcomeUnknown: Apricot may have created the record even though the request failed.
func outcomeUnknown(err error) bool {
	var ae *ApricotError
	if !errors.As(err, &ae) {
		return true
	}
	if !ae.Sent {
		return false
	}
	// A reply with Apricot's own error list means Apricot looked at the record and refused it.
	if len(ae.Problems) > 0 && ae.Status >= 400 && ae.Status < 502 {
		return false
	}
	return ae.Status == 0 || ae.Status >= 500
}

// createRefusal puts Apricot's reasons for refusing a record into plain words, one per problem.
func createRefusal(ae *ApricotError, fields []FieldInfo) string {
	labels := map[int]string{}
	for _, f := range fields {
		labels[f.ID] = f.Label
	}
	if len(ae.Problems) == 0 {
		return ae.Msg
	}
	var parts []string
	for _, p := range ae.Problems {
		label := labels[p.FieldID]
		if label == "" {
			label = "A field"
		}
		var text string
		switch {
		case reQueryError.MatchString(p.Detail):
			text = "Apricot's setup for this form is refusing new records. This often comes from a dynamic field whose query doesn't fit. Check the form's dynamic fields in Apricot."
		case reRequiredFile.MatchString(p.Detail):
			text = fmt.Sprintf("%s is a required file field. Apricot can't create records on this form while it's required.", label)
		case reRequiredVal.MatchString(p.Detail):
			text = fmt.Sprintf("%s: required, but empty.", label)
		case reBadOption.MatchString(p.Detail):
			text = fmt.Sprintf("%s: isn't one of the options.", label)
		default:
			text = fmt.Sprintf("%s: %s", label, reErrorPrefix.ReplaceAllString(p.Detail, ""))
		}
		parts = append(parts, text)
	}
	return "Apricot refused the record. " + strings.Join(parts, " ")
}

// ── The create log ──

// logCreate saves one event in the database before anything else happens (synchronous=FULL, db.go).
func (j *job) logCreate(n int, ev string, id int) error {
	_, err := database().Exec("INSERT INTO create_events (job_id, n, ev, record_id, at) VALUES (?, ?, ?, ?, ?)", j.meta.ID, n, ev, id, nowISO())
	return err
}

// createState says whether a create for row n was sent, and the record ID if Apricot answered.
func (j *job) createState(n int) (sent bool, recordID int, err error) {
	rows, err := database().Query("SELECT ev, record_id FROM create_events WHERE job_id = ? AND n = ?", j.meta.ID, n)
	if err != nil {
		return false, 0, err
	}
	defer rows.Close()
	for rows.Next() {
		var ev string
		var id int
		if err := rows.Scan(&ev, &id); err != nil {
			return false, 0, err
		}
		if ev == "send" {
			sent = true
		} else if ev == "created" && id > 0 {
			recordID = id
		}
	}
	return sent, recordID, rows.Err()
}

// loadRow is one spreadsheet row, converted: what's needed to create its record and attach its files.
type loadRow struct {
	Attrs map[string]any
	Files []loadFile
	// Label is the row's name, for example "Jane Doe".
	Label string
	// Keys are the values used to find this row's record in Apricot again (LoadSpec.KeyFields).
	Keys []string
	// Problem is set when the row can't be converted the way it was checked.
	Problem string
	// Updating: the record this row changes.
	RecordID int
}

type loadFile struct {
	FieldID int
	Path    string
	Name    string
}

// makeLoadRow converts a row exactly as the check did: same fields, mapping and day.
func makeLoadRow(conv *converter, keys []MatchKey, fields []FieldInfo, cells []string) *loadRow {
	attrs, problems := conv.convertRow(cells)
	r := &loadRow{Attrs: attrs, Files: rowFileRefs(conv, cells), Keys: keyValues(keys, attrs)}
	if conv.mapping.updating() {
		id, p := conv.recordID(cells)
		if p != nil {
			problems = append(problems, *p)
		}
		r.RecordID = id
	}
	if len(problems) > 0 {
		r.Problem = "This row changed since the check: " + problems[0].Message
	}
	if label := recordLabel(fields, attrs, 0); label != "Record 0" {
		r.Label = label
	}
	return r
}

// ── One row ──

// processLoad creates one row's record, then uploads its files. A returned error means "not
// decided yet": the loop tries it again later, and the create log makes sure that's safe.
func (j *job) processLoad(item JobItem, row *loadRow) (ItemResult, error) {
	done := func(status, message string, recordID int) (ItemResult, error) {
		return ItemResult{N: item.N, Status: status, Message: message, RecordID: recordID, At: nowISO()}, nil
	}
	if row == nil {
		return done("failed", "This row can't be read from the toolkit's copy of the CSV file.", 0)
	}
	wasSent, recordID, err := j.createState(item.N)
	if err != nil {
		return ItemResult{}, &systemicError{"The toolkit can't read its database."}
	}
	if recordID == 0 && !wasSent && row.Problem != "" {
		return done("failed", row.Problem, 0)
	}
	c, err := clientFor(j.spec.ConnectionID)
	if err != nil {
		return ItemResult{}, err
	}
	fields := j.spec.Load.Fields

	if recordID == 0 && wasSent {
		// An earlier try may have created the record without the answer arriving.
		id, outcome, err := j.findCreated(c, *row)
		if err != nil {
			return ItemResult{}, err
		}
		switch outcome {
		case "one":
			if err := j.logCreate(item.N, "created", id); err != nil {
				return ItemResult{}, err
			}
			recordID = id
		case "many":
			return done("check", "An earlier try may have created this record, and Apricot has more than one record that matches it. Check in Apricot.", 0)
		case "unknown":
			return done("check", "An earlier try may have created this record, and the toolkit can't look it up because no fields were chosen to identify records. Check in Apricot.", 0)
		}
	}

	if recordID == 0 {
		if err := j.logCreate(item.N, "send", 0); err != nil {
			return ItemResult{}, &systemicError{"The toolkit can't write to its data folder."}
		}
		id, err := c.createRecord(j.spec.FormID, j.spec.Load.Programs, row.Attrs)
		if err != nil {
			var ae *ApricotError
			if errors.As(err, &ae) && isDuplicateRefusal(ae) {
				existing, outcome, ferr := j.findCreated(c, *row)
				if ferr != nil {
					return ItemResult{}, ferr
				}
				if outcome != "one" {
					existing = 0
				}
				if wasSent && existing > 0 {
					// Our own earlier try created it.
					if err := j.logCreate(item.N, "created", existing); err != nil {
						return ItemResult{}, err
					}
					recordID = existing
				} else {
					return done("already", "Apricot already has this record. Its duplicate check matched, so nothing was created.", existing)
				}
			} else if outcomeUnknown(err) {
				// Leave the row open. The next try looks it up before creating anything.
				_, msg, _ := classify(err)
				return ItemResult{}, &systemicError{msg}
			} else if errors.As(err, &ae) {
				if ae.Status == 401 || ae.Status == 403 || ae.Status == 429 {
					return ItemResult{}, &systemicError{ae.Msg}
				}
				return done("failed", createRefusal(ae, fields), 0)
			} else {
				return ItemResult{}, err
			}
		} else {
			if err := j.logCreate(item.N, "created", id); err != nil {
				// The record exists. Keep going so its ID is recorded with the result.
				fmt.Println("  The toolkit couldn't write to its data folder:", err)
			}
			recordID = id
		}
	}

	// Files, one at a time, into the record that now exists.
	var missing []string
	for _, f := range row.Files {
		label := fmt.Sprintf("Field %d", f.FieldID)
		imageOnly := false
		for _, jf := range j.spec.Fields {
			if jf.ID == f.FieldID {
				label, imageOnly = jf.Label, jf.ImageOnly
			}
		}
		fail := func(msg string) { missing = append(missing, fmt.Sprintf("%s (%s): %s", label, f.Name, msg)) }
		switch {
		case isBlockedFile(f.Name):
			fail("program files like .exe can't be attached.")
			continue
		case imageOnly && !isImageFile(f.Name):
			fail("this is an image field, so only images can go in it.")
			continue
		}
		// A retry after an outage: don't upload a file that's already there.
		if rec, err := c.getRecord(recordID); err == nil && rec != nil {
			if existing := attachedFile(rec.Attributes, f.FieldID); existing != nil && sameFile(existing, f.Name, nil) {
				continue
			}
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
		status, msg, _, err := j.sendFile(c, recordID, f.FieldID, loc, f.Path, f.Name)
		if err != nil {
			return ItemResult{}, err // the record is logged as created, so the next try only does the files
		}
		if status != "verified" {
			if msg == "" {
				msg = "it didn't upload"
			}
			fail(strings.TrimSuffix(strings.ToLower(msg[:1])+msg[1:], "."))
		}
	}
	if len(missing) > 0 {
		return done("files_missing", "The record was created, but some files aren't on it: "+strings.Join(missing, "; ")+".", recordID)
	}
	return done("created", "", recordID)
}

// findCreated looks up a row's record by the upload's key fields.
// outcome is "one", "none", "many", or "unknown" when the upload has no key fields.
func (j *job) findCreated(c *ApricotClient, row loadRow) (id int, outcome string, err error) {
	keys := j.spec.Load.KeyFields
	if len(keys) == 0 || len(row.Keys) != len(keys) {
		return 0, "unknown", nil
	}
	criteria := make([]criterion, len(keys))
	for i, k := range keys {
		if strings.TrimSpace(row.Keys[i]) == "" {
			return 0, "unknown", nil
		}
		criteria[i] = criterion{key: k.Key, value: row.Keys[i], kind: k.Kind}
	}
	found, err := c.findByFields(j.spec.FormID, criteria)
	if err != nil {
		return 0, "", err
	}
	switch len(found) {
	case 0:
		return 0, "none", nil
	case 1:
		return found[0].ID, "one", nil
	}
	return 0, "many", nil
}

// ── Starting a record upload ──

// defaultKeyFields: the form's duplicate-check fields, as lookup keys. Name parts are looked up
// separately (a filter on the bare name field is ignored); the middle name is left out because it's
// often empty.
func defaultKeyFields(fields []FieldInfo) []MatchKey {
	var out []MatchKey
	for _, f := range fields {
		kind, _ := fieldKind(f)
		if !f.DuplicateCheck || kind == "" {
			continue
		}
		switch kind {
		case kindName:
			out = append(out, MatchKey{Key: fieldKey(f.ID, "first"), Kind: "text"}, MatchKey{Key: fieldKey(f.ID, "last"), Kind: "text"})
		case kindDate:
			out = append(out, MatchKey{Key: fieldKey(f.ID, ""), Kind: "date"})
		case kindAddress, kindMulti, kindFile:
			// Not usable as a lookup filter.
		default:
			out = append(out, MatchKey{Key: fieldKey(f.ID, ""), Kind: "text"})
		}
	}
	return out
}

func keyValues(keys []MatchKey, attrs map[string]any) []string {
	out := make([]string, len(keys))
	for i, k := range keys {
		out[i] = strings.TrimSpace(stringify(attrs[k.Key]))
	}
	return out
}

// requiredFileFields are file fields that block every create through the API (verified).
func requiredFileFields(fields []FieldInfo) []FieldInfo {
	var out []FieldInfo
	for _, f := range fields {
		if k, _ := fieldKind(f); k == kindFile && f.Required {
			out = append(out, f)
		}
	}
	return out
}

// LoadRequest starts a record upload from a finished check.
type LoadRequest struct {
	CheckID  string `json:"checkId"`
	FormName string `json:"formName"`
	Programs []int  `json:"programs"`
	// Updating: replace a file the record already has.
	ReplaceExisting bool `json:"replaceExisting"`
}

// createLoadJob starts an upload from a finished check: its rows, its field choices, and its file locations.
func createLoadJob(c *ApricotClient, connectionID string, req LoadRequest) (JobSummary, error) {
	conn := getConnection(connectionID)
	if conn == nil {
		return JobSummary{}, fileErr("This connection no longer exists.")
	}
	chk, err := loadCheck(req.CheckID)
	if err != nil {
		return JobSummary{}, err
	}
	if chk.ConnectionID != connectionID {
		return JobSummary{}, fileErr("This check was made with another connection. Check the rows again.")
	}
	if len(chk.Summary.MappingProblems) > 0 {
		return JobSummary{}, fileErr("The field choices have a problem: " + chk.Summary.MappingProblems[0].Message)
	}
	if chk.Summary.Ready == 0 {
		return JobSummary{}, fileErr("No rows are ready to create.")
	}
	c.forgetFields(chk.FormID) // read the form again: an admin may have just changed it
	fields, err := c.fields(chk.FormID)
	if err != nil {
		return JobSummary{}, err
	}
	if rf := requiredFileFields(fields); len(rf) > 0 && !chk.Mapping.updating() {
		return JobSummary{}, fileErr(fmt.Sprintf("%s is still required on the form. Apricot can't create records while a file field is required.", rf[0].Label))
	}
	if formChanged(chk.Fields, fields) {
		return JobSummary{}, fileErr("The form changed in Apricot since the check. Check the rows again.")
	}
	locations := chk.Summary.Locations
	location := FileLocation{Kind: "web"} // no files: the location is never used
	if len(locations) > 0 {
		location = locations[0]
	}
	label := strings.Join(chk.Summary.LocationLabels, " + ")
	sheet, err := getSheet(chk.SheetID)
	if err != nil {
		return JobSummary{}, err
	}
	skip, err := problemRows(chk.ID)
	if err != nil {
		return JobSummary{}, err
	}
	if label == "" {
		label = sheet.Name
	}
	spec := JobSpec{ConnectionID: connectionID, FormID: chk.FormID, FormName: req.FormName, Location: location, Locations: locations,
		LocationLabel: label, LocationLabels: chk.Summary.LocationLabels, Kind: "load", Fields: []JobField{}, ReplaceExisting: req.ReplaceExisting,
		Load: &LoadSpec{CheckID: chk.ID, SheetID: chk.SheetID, SheetName: sheet.Name, Columns: sheet.Columns, Programs: req.Programs, KeyFields: chk.Keys,
			Mapping: chk.Mapping, Fields: chk.Fields, Today: chk.Today, FileLocations: chk.Summary.FileLocations}}
	for _, f := range fields {
		if k, _ := fieldKind(f); k == kindFile {
			spec.Fields = append(spec.Fields, JobField{ID: f.ID, Label: f.Label, ImageOnly: f.TypeID == fieldTypeImage})
		}
	}
	meta := jobMeta{ID: newJobID(), CreatedAt: nowISO(), State: "ready", ConnectionName: conn.Name, Environment: conn.Environment}
	if err := copyFileIndex(chk.ID, meta.ID); err != nil {
		return JobSummary{}, err
	}
	j, err := insertJobItems(meta, spec, sheet.RowCount-len(skip), func(add func(JobItem) error) error {
		for n := 0; n < sheet.RowCount; n++ {
			if !skip[n] {
				if err := add(JobItem{N: n}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return JobSummary{}, err
	}
	return j.summary(), nil
}
