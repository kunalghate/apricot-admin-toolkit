package main

// The Check step: every row of the spreadsheet is converted and checked on this computer, before
// anything is created. Only problems are saved (check_problems); the summary groups them so a
// million-row spreadsheet still shows a short list ("Date of Birth: 412 rows aren't real dates").
// Nothing is sent to Apricot except a read of the form.

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type ProblemGroup struct {
	FieldID int    `json:"fieldId"`
	Part    string `json:"part,omitempty"`
	Message string `json:"message"`
	Rows    int    `json:"rows"`
	// A few examples: spreadsheet row numbers and the values.
	Examples []ProblemExample `json:"examples"`
}

type ProblemExample struct {
	SheetRow int    `json:"sheetRow"`
	Value    string `json:"value,omitempty"`
}

type CheckSummary struct {
	ID              string           `json:"id"`
	State           string           `json:"state"` // "running", "done" or "failed"
	Message         string           `json:"message,omitempty"`
	Total           int              `json:"total"`
	Checked         int              `json:"checked"`
	Ready           int              `json:"ready"`
	WithProblems    int              `json:"withProblems"`
	Duplicates      int              `json:"duplicates"`
	Empty           int              `json:"empty"`
	Groups          []ProblemGroup   `json:"groups"`
	MappingProblems []MappingProblem `json:"mappingProblems"`
	KeyFields       []MatchKey       `json:"keyFields"`
	// File fields that are required on the form. Apricot creates no records while there are any.
	RequiredFileFields []int `json:"requiredFileFields"`
	// The form has no duplicate-check fields, so Apricot won't stop a second copy of a record.
	NoDuplicateCheck bool   `json:"noDuplicateCheck"`
	SheetID          string `json:"sheetId"`
	FormID           int    `json:"formId"`
	Today            string `json:"today"`
	// Where each file field's files are: the upload uses the same locations, and the file list the
	// check made of them.
	Locations      []FileLocation `json:"locations,omitempty"`
	LocationLabels []string       `json:"locationLabels,omitempty"`
	FileLocations  map[int]int    `json:"fileLocations,omitempty"`
}

// CheckFiles says where the files named in file columns are.
type CheckFiles struct {
	Locations     []FileLocation
	Labels        []string
	FileLocations map[int]int // file field ID → index in Locations
}

type runningCheck struct {
	mu      sync.Mutex
	summary CheckSummary
}

var (
	checksMu sync.Mutex
	checks   = map[string]*runningCheck{}
)

const emptyRowMessage = "The row is empty."

// startCheck reads the form once (fresh: an admin may have just changed it) and checks every row in
// the background. The page asks for progress with checkStatus.
func startCheck(c *ApricotClient, connectionID string, formID int, sheetID string, m LoadMapping, keys []MatchKey, files CheckFiles) (CheckSummary, error) {
	sheet, err := getSheet(sheetID)
	if err != nil {
		return CheckSummary{}, err
	}
	c.forgetFields(formID)
	fields, err := c.fields(formID)
	if err != nil {
		return CheckSummary{}, err
	}
	if keys == nil {
		keys = defaultKeyFields(fields)
	}
	if keys == nil {
		keys = []MatchKey{}
	}
	for _, k := range keys {
		if !reMatchKey.MatchString(k.Key) {
			return CheckSummary{}, httpErr(400, "The fields that identify records aren't valid.")
		}
	}
	today := time.Now().Format("2006-01-02")
	s := CheckSummary{ID: newID(), State: "running", Total: sheet.RowCount, Groups: []ProblemGroup{}, KeyFields: keys,
		MappingProblems: checkMapping(fields, m, len(sheet.Columns)), RequiredFileFields: []int{}, SheetID: sheetID, FormID: formID, Today: today}
	if s.MappingProblems == nil {
		s.MappingProblems = []MappingProblem{}
	}
	// Every mapped file field needs to know where its files are.
	s.Locations, s.LocationLabels, s.FileLocations = files.Locations, files.Labels, map[int]int{}
	for _, fm := range m.Fields {
		f := fieldByID(fields, fm.FieldID)
		if f == nil || f.Kind != kindFile || fm.Column == nil {
			continue
		}
		if i, ok := files.FileLocations[fm.FieldID]; ok && i >= 0 && i < len(files.Locations) {
			s.FileLocations[fm.FieldID] = i
		} else {
			s.MappingProblems = append(s.MappingProblems, MappingProblem{FieldID: fm.FieldID, Message: "Select where the files are."})
		}
	}
	for _, f := range requiredFileFields(fields) {
		s.RequiredFileFields = append(s.RequiredFileFields, f.ID)
	}
	s.NoDuplicateCheck = !m.updating() && len(defaultKeyFields(fields)) == 0
	mj, _ := json.Marshal(m)
	kj, _ := json.Marshal(keys)
	fj, _ := json.Marshal(fields)
	if _, err := database().Exec(`INSERT INTO checks (id, connection_id, form_id, sheet_id, mapping, key_fields, fields, today, created_at, state)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'running')`, s.ID, connectionID, formID, sheetID, string(mj), string(kj), string(fj), today, nowISO()); err != nil {
		return CheckSummary{}, err
	}
	rc := &runningCheck{summary: s}
	checksMu.Lock()
	checks[s.ID] = rc
	checksMu.Unlock()
	if len(s.MappingProblems) > 0 {
		// The rows can't be checked until the mapping is fixed.
		rc.finish("done", "")
		return rc.get(), nil
	}
	go rc.run(fields, m, keys, today)
	return rc.get(), nil
}

func (rc *runningCheck) get() CheckSummary {
	rc.mu.Lock()
	defer rc.mu.Unlock()
	s := rc.summary
	s.Groups = append([]ProblemGroup{}, s.Groups...) // never null: the page reads its length
	return s
}

func (rc *runningCheck) finish(state, message string) {
	rc.mu.Lock()
	rc.summary.State, rc.summary.Message = state, message
	b, _ := json.Marshal(rc.summary)
	id := rc.summary.ID
	rc.mu.Unlock()
	_, _ = database().Exec("UPDATE checks SET state = ?, summary = ? WHERE id = ?", state, string(b), id)
}

type groupKey struct {
	field         int
	part, message string
}

func (rc *runningCheck) run(fields []FieldInfo, m LoadMapping, keys []MatchKey, today string) {
	day, _ := time.Parse("2006-01-02", today)
	conv := newConverter(fields, m, day)
	// List the file locations once. The upload reuses this list.
	var idx fileIndex
	if len(rc.summary.FileLocations) > 0 {
		rc.mu.Lock()
		rc.summary.Message = "Finding the files…"
		rc.mu.Unlock()
		var err error
		if idx, err = buildFileIndex(rc.summary.Locations); err != nil {
			_, msg, _ := classify(err)
			rc.finish("failed", "The files couldn't be listed: "+msg)
			return
		}
		if err := saveFileIndex(rc.summary.ID, idx); err != nil {
			rc.finish("failed", "The toolkit can't write to its data folder.")
			return
		}
		rc.mu.Lock()
		rc.summary.Message = ""
		rc.mu.Unlock()
	}
	sr, err := openSheet(rc.summary.SheetID)
	if err != nil {
		rc.finish("failed", err.Error())
		return
	}
	defer sr.Close()
	db := database()
	tx, err := db.Begin()
	if err != nil {
		rc.finish("failed", "The toolkit can't write to its database.")
		return
	}
	ins, _ := tx.Prepare("INSERT INTO check_problems (check_id, n, field_id, part, value, message, duplicate_of) VALUES (?, ?, ?, ?, ?, ?, ?)")
	commit := func() error {
		ins.Close()
		if err := tx.Commit(); err != nil {
			return err
		}
		if tx, err = db.Begin(); err != nil {
			return err
		}
		ins, err = tx.Prepare("INSERT INTO check_problems (check_id, n, field_id, part, value, message, duplicate_of) VALUES (?, ?, ?, ?, ?, ?, ?)")
		return err
	}
	groups := map[groupKey]*ProblemGroup{}
	var order []groupKey
	addGroup := func(p ValueProblem, n int, dup *int) {
		k := groupKey{p.FieldID, p.Part, p.Message}
		if dup != nil {
			k.message = "Same record as an earlier row."
		}
		g := groups[k]
		if g == nil {
			g = &ProblemGroup{FieldID: k.field, Part: k.part, Message: k.message, Examples: []ProblemExample{}}
			groups[k] = g
			order = append(order, k)
		}
		g.Rows++
		if len(g.Examples) < 5 {
			g.Examples = append(g.Examples, ProblemExample{SheetRow: sheetRowNumber(n), Value: truncate(p.Value, 80)})
		}
	}
	// A short fingerprint of each row's key values finds rows that repeat an earlier row. 16 bytes
	// per row: about 30 MB for a million rows.
	seen := map[[16]byte]int{}
	ready, withProblems, duplicates, empty := 0, 0, 0, 0
	id := rc.summary.ID
	err = sr.each(func(n int, row []string) error {
		if allEmpty(row) {
			empty++
			_, err := ins.Exec(id, n, 0, "", "", emptyRowMessage, nil)
			return err
		}
		attrs, problems := conv.convertRow(row)
		problems = append(problems, conv.fileProblems(row)...)
		for id, cell := range conv.rowFiles(row) {
			if loc, ok := rc.summary.FileLocations[id]; ok {
				// Web links need no folder, so a cell that isn't a link has nowhere to come from.
				if loc >= 0 && loc < len(rc.summary.Locations) && rc.summary.Locations[loc].Kind == "web" && !isURL(cell) {
					problems = append(problems, ValueProblem{FieldID: id, Value: cell, Message: "Isn't a web link."})
					continue
				}
				switch _, problem := idx.resolve(loc, cell); problem {
				case "missing":
					problems = append(problems, ValueProblem{FieldID: id, Value: cell, Message: "Isn't in the location."})
				case "ambiguous":
					problems = append(problems, ValueProblem{FieldID: id, Value: cell, Message: "Several folders in the location have a file with this name. Give its path instead."})
				}
			}
		}
		dupKey := ""
		if m.updating() {
			// Updating: rows are told apart by record ID.
			if id, p := conv.recordID(row); p != nil {
				problems = append(problems, *p)
			} else {
				dupKey = "record " + strconv.Itoa(id)
				if len(attrs) == 0 && len(conv.rowFiles(row)) == 0 && len(problems) == 0 {
					problems = append(problems, ValueProblem{Message: "Nothing to change: every chosen cell in this row is empty."})
				}
			}
		} else {
			dupKey = duplicateKey(keyValues(keys, attrs))
		}
		var dupOf *int
		if len(problems) == 0 {
			if k := dupKey; k != "" {
				sum := sha256.Sum256([]byte(k))
				var fp [16]byte
				copy(fp[:], sum[:16])
				if first, ok := seen[fp]; ok {
					dupOf = ptr(first)
					problems = []ValueProblem{{Message: fmt.Sprintf("Same record as row %d. Keep only one of them.", sheetRowNumber(first))}}
					if m.updating() {
						problems[0].FieldID = recordIDField
					}
				} else {
					seen[fp] = n
				}
			}
		}
		if len(problems) == 0 {
			ready++
		} else if dupOf != nil {
			duplicates++
		} else {
			withProblems++
		}
		for _, p := range problems {
			var d any
			if dupOf != nil {
				d = *dupOf
			}
			if _, err := ins.Exec(id, n, p.FieldID, p.Part, truncate(p.Value, 200), p.Message, d); err != nil {
				return err
			}
			addGroup(p, n, dupOf)
		}
		if (n+1)%2000 == 0 {
			if err := commit(); err != nil {
				return err
			}
			rc.mu.Lock()
			rc.summary.Checked = n + 1
			rc.mu.Unlock()
		}
		return nil
	})
	if err == nil {
		ins.Close()
		err = tx.Commit()
	} else {
		ins.Close()
		tx.Rollback()
	}
	if err != nil {
		rc.finish("failed", "The check stopped: "+err.Error())
		return
	}
	// The groups with the most rows first, so the biggest problems are at the top.
	list := make([]ProblemGroup, 0, len(order))
	for _, k := range order {
		list = append(list, *groups[k])
	}
	sort.SliceStable(list, func(a, b int) bool { return list[a].Rows > list[b].Rows })
	rc.mu.Lock()
	rc.summary.Checked = rc.summary.Total
	rc.summary.Ready, rc.summary.WithProblems, rc.summary.Duplicates, rc.summary.Empty = ready, withProblems, duplicates, empty
	rc.summary.Groups = list
	rc.mu.Unlock()
	rc.finish("done", "")
	compactDatabase()
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

// fileProblems: required file fields with no file in the row.
func (c *converter) fileProblems(row []string) []ValueProblem {
	var out []ValueProblem
	files := c.rowFiles(row)
	for _, fm := range c.mapping.Fields {
		f := c.fields[fm.FieldID]
		// Updating: the record may already have its required file.
		if !c.mapping.updating() && c.kinds[fm.FieldID] == kindFile && mustHaveValue(f) && files[f.ID] == "" {
			out = append(out, ValueProblem{FieldID: f.ID, Message: "Required, but no file is given."})
		}
	}
	for id, name := range files {
		if isBlockedFile(name) {
			out = append(out, ValueProblem{FieldID: id, Value: name, Message: "Program files like .exe can't be attached."})
		} else if c.fields[id].TypeID == fieldTypeImage && !isImageFile(name) {
			out = append(out, ValueProblem{FieldID: id, Value: name, Message: "This is an image field, so only images can go in it."})
		}
	}
	return out
}

// rowFileRefs turns a row's file cells into files to upload: a path relative to the location.
func rowFileRefs(c *converter, row []string) []loadFile {
	var out []loadFile
	for id, p := range c.rowFiles(row) {
		clean := slashed(cleanPath(p))
		out = append(out, loadFile{FieldID: id, Path: clean, Name: path.Base(clean)})
	}
	sort.Slice(out, func(a, b int) bool { return out[a].FieldID < out[b].FieldID })
	return out
}

func checkStatus(id string) (CheckSummary, error) {
	checksMu.Lock()
	rc := checks[id]
	checksMu.Unlock()
	if rc != nil {
		return rc.get(), nil
	}
	var state string
	var summary sql.NullString
	err := database().QueryRow("SELECT state, summary FROM checks WHERE id = ?", id).Scan(&state, &summary)
	if errors.Is(err, sql.ErrNoRows) {
		return CheckSummary{}, httpErr(404, "This check is no longer in the toolkit. Check the rows again.")
	}
	if err != nil {
		return CheckSummary{}, err
	}
	var s CheckSummary
	if !summary.Valid || json.Unmarshal([]byte(summary.String), &s) != nil {
		// The toolkit closed while this check ran.
		return CheckSummary{ID: id, State: "failed", Message: "The check didn't finish. Check the rows again."}, nil
	}
	return s, nil
}

type CheckProblem struct {
	SheetRow    int    `json:"sheetRow"`
	FieldID     int    `json:"fieldId"`
	Part        string `json:"part,omitempty"`
	Value       string `json:"value,omitempty"`
	Message     string `json:"message"`
	DuplicateOf *int   `json:"duplicateOf,omitempty"`
}

// checkProblems lists problems a page at a time, optionally only for one field.
func checkProblems(id string, fieldID *int, offset, limit int) (int, []CheckProblem, error) {
	where := "check_id = ? AND message <> ?"
	args := []any{id, emptyRowMessage}
	if fieldID != nil {
		where += " AND field_id = ?"
		args = append(args, *fieldID)
	}
	var total int
	if err := database().QueryRow("SELECT COUNT(*) FROM check_problems WHERE "+where, args...).Scan(&total); err != nil {
		return 0, nil, err
	}
	rows, err := database().Query("SELECT n, field_id, part, value, message, duplicate_of FROM check_problems WHERE "+where+" ORDER BY n LIMIT ? OFFSET ?", append(args, limit, offset)...)
	if err != nil {
		return 0, nil, err
	}
	defer rows.Close()
	out := []CheckProblem{}
	for rows.Next() {
		var p CheckProblem
		var n int
		var dup sql.NullInt64
		if rows.Scan(&n, &p.FieldID, &p.Part, &p.Value, &p.Message, &dup) == nil {
			p.SheetRow = sheetRowNumber(n)
			if dup.Valid {
				p.DuplicateOf = ptr(sheetRowNumber(int(dup.Int64)))
			}
			out = append(out, p)
		}
	}
	return total, out, nil
}

// savedCheck is a finished check, with what's needed to create its rows.
type savedCheck struct {
	ID, ConnectionID, SheetID, Today string
	FormID                           int
	Mapping                          LoadMapping
	Keys                             []MatchKey
	Fields                           []FieldInfo
	Summary                          CheckSummary
}

func loadCheck(id string) (*savedCheck, error) {
	var c savedCheck
	var mapping, keys, fields string
	var summary sql.NullString
	var state string
	err := database().QueryRow("SELECT id, connection_id, form_id, sheet_id, mapping, key_fields, fields, today, state, summary FROM checks WHERE id = ?", id).
		Scan(&c.ID, &c.ConnectionID, &c.FormID, &c.SheetID, &mapping, &keys, &fields, &c.Today, &state, &summary)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpErr(404, "This check is no longer in the toolkit. Check the rows again.")
	}
	if err != nil {
		return nil, err
	}
	if state != "done" || !summary.Valid {
		return nil, httpErr(400, "The check hasn't finished.")
	}
	_ = json.Unmarshal([]byte(mapping), &c.Mapping)
	_ = json.Unmarshal([]byte(keys), &c.Keys)
	_ = json.Unmarshal([]byte(fields), &c.Fields)
	_ = json.Unmarshal([]byte(summary.String), &c.Summary)
	return &c, nil
}

// problemRows returns the rows the check found a problem in (including empty and repeated rows).
func problemRows(checkID string) (map[int]bool, error) {
	rows, err := database().Query("SELECT DISTINCT n FROM check_problems WHERE check_id = ?", checkID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int]bool{}
	for rows.Next() {
		var n int
		if rows.Scan(&n) == nil {
			out[n] = true
		}
	}
	return out, rows.Err()
}

// formChanged compares the fields that matter for values. If the form changed since the check,
// the checked values may no longer fit.
func formChanged(before, now []FieldInfo) bool {
	sig := func(fs []FieldInfo) string {
		var parts []string
		for _, f := range fs {
			opts := make([]string, len(f.Options))
			for i, o := range f.Options {
				opts[i] = o.Value
			}
			parts = append(parts, fmt.Sprintf("%d:%d:%v:%v:%v:%v:%v:%s:%s:%s", f.ID, f.TypeID, f.Required, f.Active, f.Hidden, f.Readonly, f.DuplicateCheck,
				strings.Join(opts, "\x1f"), f.Props["allow_other"], f.Props["phone_type"]))
		}
		sort.Strings(parts)
		return strings.Join(parts, "\n")
	}
	return sig(before) != sig(now)
}

// duplicateKey compares key values without case. Empty when any key value is empty.
func duplicateKey(keys []string) string {
	if len(keys) == 0 {
		return ""
	}
	parts := make([]string, len(keys))
	for i, k := range keys {
		k = strings.ToLower(strings.TrimSpace(k))
		if k == "" {
			return ""
		}
		parts[i] = k
	}
	return strings.Join(parts, keySep)
}

func fieldByID(fields []FieldInfo, id int) *FieldInfo {
	for i := range fields {
		if fields[i].ID == id {
			return &fields[i]
		}
	}
	return nil
}
