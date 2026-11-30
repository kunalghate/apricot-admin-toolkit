package main

// Turning spreadsheet rows into Apricot record values, and checking them, before anything is created.
// Everything here runs on this computer and has no side effects: the record that gets created is
// exactly what the Check step showed. The rules come from the live API (docs/design/create-records.md):
// the API lets wrong values through in several places, so the toolkit checks them itself.

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// FieldMap says where one field's value comes from. Exactly one source is set:
// Column, Fixed, Parts (name and address fields) or OptionColumns (checkbox and multi-select).
type FieldMap struct {
	FieldID int     `json:"fieldId"`
	Column  *int    `json:"column,omitempty"`
	Fixed   *string `json:"fixed,omitempty"`
	// Name and address fields: part ("first", "city", ...) → column.
	Parts map[string]int `json:"parts,omitempty"`
	// A full name in one column: "first_last" ("Jane Doe") or "last_first" ("Doe, Jane").
	NameOrder string `json:"nameOrder,omitempty"`
	// Checkbox and multi-select: what separates several answers in one cell (",", ";", "|" or "\n").
	Separator string `json:"separator,omitempty"`
	// Checkbox and multi-select with one yes/no column per option: option text → column.
	OptionColumns map[string]int `json:"optionColumns,omitempty"`
	// Choices: spreadsheet value (looseKey) → option text. "" means leave the field empty.
	Values map[string]string `json:"values,omitempty"`
	// Dates like 03/04/2010: "mdy" or "dmy".
	DateOrder string `json:"dateOrder,omitempty"`
}

type LoadMapping struct {
	// Mode is "create" (new records, the default) or "update" (existing records, by record ID).
	Mode   string     `json:"mode,omitempty"`
	Fields []FieldMap `json:"fields"`
	// Cell values that mean "no value", for example N/A or NULL. Compared without case.
	EmptyValues []string `json:"emptyValues,omitempty"`
	// Updating: the column with each row's Apricot record ID.
	RecordID *int `json:"recordId,omitempty"`
	// Updating: an empty cell clears the field in Apricot. Off by default: an empty cell leaves the
	// Apricot value as it is (the API clears a field when it's sent "", verified).
	ClearEmpty bool `json:"clearEmpty,omitempty"`
}

// recordIDField is the FieldID of problems about the Record ID column.
const recordIDField = -1

func (m LoadMapping) updating() bool { return m.Mode == "update" }

// ValueProblem is one thing wrong with one value in one row.
type ValueProblem struct {
	FieldID int    `json:"fieldId"`
	Part    string `json:"part,omitempty"`
	Value   string `json:"value,omitempty"`
	Message string `json:"message"`
}

// MappingProblem is something wrong with the mapping itself, before any row is looked at.
type MappingProblem struct {
	FieldID int    `json:"fieldId"`
	Message string `json:"message"`
}

var (
	checkedWords   = map[string]bool{"yes": true, "y": true, "x": true, "true": true, "1": true, "checked": true, "on": true}
	uncheckedWords = map[string]bool{"": true, "no": true, "n": true, "false": true, "0": true, "unchecked": true, "off": true}
)

// converter holds what's needed to convert many rows with one mapping.
type converter struct {
	fields  map[int]FieldInfo
	kinds   map[int]string
	mapping LoadMapping
	empty   map[string]bool
	today   time.Time
}

func newConverter(fields []FieldInfo, m LoadMapping, today time.Time) *converter {
	c := &converter{fields: map[int]FieldInfo{}, kinds: map[int]string{}, mapping: m, empty: map[string]bool{}, today: today}
	for _, f := range fields {
		c.fields[f.ID] = f
		if k, _ := fieldKind(f); k != "" {
			c.kinds[f.ID] = k
		}
	}
	for _, v := range m.EmptyValues {
		c.empty[strings.ToLower(strings.TrimSpace(v))] = true
	}
	return c
}

// checkMapping finds problems with the mapping: fields that can't be filled, columns that don't
// exist, choices that point at no option, and required fields with no source.
func checkMapping(fields []FieldInfo, m LoadMapping, columns int) []MappingProblem {
	c := newConverter(fields, m, time.Now())
	var out []MappingProblem
	bad := func(id int, msg string, a ...any) {
		out = append(out, MappingProblem{FieldID: id, Message: fmt.Sprintf(msg, a...)})
	}
	col := func(id, n int) bool {
		if n < 0 || n >= columns {
			bad(id, "The spreadsheet doesn't have column %d.", n+1)
			return false
		}
		return true
	}
	if m.Mode != "" && m.Mode != "create" && m.Mode != "update" {
		bad(0, "Choose whether to create new records or update existing ones.")
	}
	if m.updating() {
		if m.RecordID == nil {
			bad(recordIDField, "Choose the column with the Apricot record IDs.")
		} else {
			col(recordIDField, *m.RecordID)
		}
	}
	mapped := map[int]bool{}
	for _, fm := range m.Fields {
		f, ok := c.fields[fm.FieldID]
		if !ok {
			bad(fm.FieldID, "This field isn't on the form.")
			continue
		}
		kind := c.kinds[f.ID]
		if kind == "" {
			bad(f.ID, "The toolkit can't fill this field.")
			continue
		}
		if mapped[f.ID] {
			bad(f.ID, "This field is set twice.")
			continue
		}
		mapped[f.ID] = true
		sources := 0
		if fm.Column != nil {
			sources++
			col(f.ID, *fm.Column)
		}
		if fm.Fixed != nil {
			sources++
		}
		if len(fm.Parts) > 0 {
			sources++
			for part, n := range fm.Parts {
				if !isPart(f, part) {
					bad(f.ID, "This field has no part called %q.", part)
				}
				col(f.ID, n)
			}
		}
		if len(fm.OptionColumns) > 0 {
			sources++
			if kind != kindMulti {
				bad(f.ID, "Only checkbox and multi-select fields can take one column per option.")
			}
			for opt, n := range fm.OptionColumns {
				if _, ok := optionText(f, opt); !ok {
					bad(f.ID, "%q isn't one of this field's options.", opt)
				}
				col(f.ID, n)
			}
		}
		if sources != 1 {
			bad(f.ID, "Choose one column or one value for this field.")
		}
		if kind == kindName && fm.Column != nil && fm.NameOrder != "first_last" && fm.NameOrder != "last_first" {
			bad(f.ID, "Choose how the names in this column are written.")
		}
		if (kind == kindAddress) && fm.Column != nil {
			bad(f.ID, "Choose a column for each part of the address.")
		}
		if kind == kindMulti && fm.Column != nil && fm.Separator == "" {
			bad(f.ID, "Choose what separates several answers in one cell.")
		}
		if fm.DateOrder != "" && fm.DateOrder != "mdy" && fm.DateOrder != "dmy" {
			bad(f.ID, "The date order isn't valid.")
		}
		for from, to := range fm.Values {
			if to == "" {
				continue
			}
			if _, ok := optionText(f, to); !ok && f.Props["allow_other"] != "1" {
				bad(f.ID, "%q (for %q) isn't one of this field's options.", to, from)
			}
		}
	}
	for _, f := range fields {
		// Updating changes only the mapped fields, so unmapped required fields keep their values.
		if !m.updating() && c.kinds[f.ID] != "" && c.kinds[f.ID] != kindFile && mustHaveValue(f) && !mapped[f.ID] {
			bad(f.ID, "This field is required. Choose a column or a value for it.")
		}
	}
	return out
}

// convertRow turns one spreadsheet row into record attributes. Empty fields are left out.
// File fields aren't attributes: see rowFiles.
func (c *converter) convertRow(row []string) (map[string]any, []ValueProblem) {
	attrs := map[string]any{}
	var problems []ValueProblem
	cell := func(n int) string {
		if n < 0 || n >= len(row) {
			return ""
		}
		v := strings.TrimSpace(row[n])
		if c.empty[strings.ToLower(v)] {
			return ""
		}
		return v
	}
	for _, fm := range c.mapping.Fields {
		f, ok := c.fields[fm.FieldID]
		kind := c.kinds[fm.FieldID]
		if !ok || kind == "" || kind == kindFile {
			continue
		}
		add := func(part, value, msg string) {
			problems = append(problems, ValueProblem{FieldID: f.ID, Part: part, Value: value, Message: msg})
		}
		update := c.mapping.updating()
		// emptied decides what an empty value means. Creating: a required field needs a value.
		// Updating: the Apricot value stays, unless the upload clears empty cells. Apricot refuses to
		// clear a required field (verified), so the toolkit doesn't try.
		emptied := func(keys ...string) {
			switch {
			case !update:
				if mustHaveValue(f) {
					add("", "", "Required, but empty.")
				}
			case !c.mapping.ClearEmpty:
			case f.Required:
				add("", "", "Required in Apricot, so it can't be cleared.")
			default:
				for _, k := range keys {
					attrs[k] = ""
				}
			}
		}
		raw := ""
		switch {
		case fm.Column != nil:
			raw = cell(*fm.Column)
		case fm.Fixed != nil:
			raw = strings.TrimSpace(*fm.Fixed)
		}

		switch kind {
		case kindName:
			parts := map[string]string{}
			if len(fm.Parts) > 0 {
				for p, n := range fm.Parts {
					parts[p] = cell(n)
				}
			} else if raw != "" {
				parts = splitName(raw, fm.NameOrder)
			}
			if update {
				// Only the parts that come from the spreadsheet change.
				var given []string
				if len(fm.Parts) > 0 {
					for p := range fm.Parts {
						given = append(given, p)
					}
				} else if raw != "" {
					given = nameParts
				}
				var keys []string
				filled := false
				for _, p := range given {
					keys = append(keys, fieldKey(f.ID, p))
					if parts[p] != "" {
						filled = true
					}
				}
				if !filled {
					emptied(keys...)
					continue
				}
				for _, p := range given {
					switch {
					case parts[p] != "":
						attrs[fieldKey(f.ID, p)] = parts[p]
					case !c.mapping.ClearEmpty:
					case f.Required && p != "middle":
						add(p, "", fmt.Sprintf("The %s name is empty, and it's required in Apricot.", p))
					default:
						attrs[fieldKey(f.ID, p)] = ""
					}
				}
				continue
			}
			for _, p := range nameParts {
				if v := parts[p]; v != "" {
					attrs[fieldKey(f.ID, p)] = v
				}
			}
			// The API accepts a required Name with only a last name. The toolkit wants both.
			if mustHaveValue(f) {
				if parts["first"] == "" && parts["last"] == "" {
					add("", "", "Required, but empty.")
				} else if parts["first"] == "" {
					add("first", "", "The first name is empty.")
				} else if parts["last"] == "" {
					add("last", "", "The last name is empty.")
				}
			}
			continue

		case kindAddress:
			filled := false
			var keys []string
			for p, n := range fm.Parts {
				keys = append(keys, fieldKey(f.ID, p))
				v := cell(n)
				if v == "" {
					if update && c.mapping.ClearEmpty {
						attrs[fieldKey(f.ID, p)] = ""
					}
					continue
				}
				if p == "zip" {
					z, msg := cleanZip(v)
					if msg != "" {
						add(p, v, msg)
						continue
					}
					v = z
				}
				if p == "state" && len(v) == 2 {
					v = strings.ToUpper(v)
				}
				attrs[fieldKey(f.ID, p)] = v
				filled = true
			}
			if !filled {
				for _, k := range keys {
					delete(attrs, k)
				}
				emptied(keys...)
				continue
			}
			if update {
				continue // Apricot checks the parts against what the record already has
			}
			// Apricot enforces require_line1/city/zip once any part has a value (verified).
			for _, p := range requiredAddressParts(f) {
				if _, ok := attrs[fieldKey(f.ID, p)]; !ok {
					add(p, "", fmt.Sprintf("The %s is empty.", addressPartName(p)))
				}
			}
			continue

		case kindMulti:
			var picked []string
			if len(fm.OptionColumns) > 0 {
				for _, o := range f.Options {
					n, ok := fm.OptionColumns[o.Value]
					if !ok {
						continue
					}
					v := strings.ToLower(cell(n))
					switch {
					case checkedWords[v]:
						picked = append(picked, o.Value)
					case uncheckedWords[v]:
					default:
						add("", cell(n), fmt.Sprintf("Should say yes or no for %q.", o.Value))
					}
				}
			} else if raw != "" {
				var bad []string
				picked, bad = c.splitAnswers(f, fm, raw)
				for _, b := range bad {
					add("", b, "Isn't one of the options.")
				}
				if len(bad) > 0 {
					continue
				}
			}
			if len(picked) == 0 {
				emptied(fieldKey(f.ID, ""))
				continue
			}
			attrs[fieldKey(f.ID, "")] = strings.Join(picked, "|")
			continue
		}

		if raw == "" {
			emptied(fieldKey(f.ID, ""))
			continue
		}
		v, msg := c.convertValue(f, kind, fm, raw)
		if msg != "" {
			add("", raw, msg)
			continue
		}
		if v != nil {
			attrs[fieldKey(f.ID, "")] = v
		} else if !update && mustHaveValue(f) {
			add("", raw, "Required, but this value means leave it empty.")
		} else if update {
			emptied(fieldKey(f.ID, ""))
		}
	}
	return attrs, problems
}

// convertValue converts one non-empty value. A nil value with no message means "leave empty".
func (c *converter) convertValue(f FieldInfo, kind string, fm FieldMap, raw string) (any, string) {
	switch kind {
	case kindText, kindLongText, kindURL:
		if kind != kindLongText {
			raw = strings.Join(strings.Fields(raw), " ")
		}
		if n, err := strconv.Atoi(f.Props["char_limit"]); err == nil && n > 0 && len([]rune(raw)) > n {
			return nil, fmt.Sprintf("Is longer than the limit of %d characters.", n)
		}
		if n, err := strconv.Atoi(f.Props["word_limit"]); err == nil && n > 0 && len(strings.Fields(raw)) > n {
			return nil, fmt.Sprintf("Is longer than the limit of %d words.", n)
		}
		return raw, ""
	case kindNumber:
		n, ok := parseNumber(raw)
		if !ok {
			return nil, "Isn't a number."
		}
		if lo, err := strconv.ParseFloat(f.Props["minimum_value"], 64); err == nil && n < lo {
			return nil, fmt.Sprintf("Is less than the minimum of %s.", f.Props["minimum_value"])
		}
		if hi, err := strconv.ParseFloat(f.Props["maximum_value"], 64); err == nil && n > hi {
			return nil, fmt.Sprintf("Is more than the maximum of %s.", f.Props["maximum_value"])
		}
		return json.Number(strconv.FormatFloat(n, 'f', -1, 64)), ""
	case kindDate:
		d, msg := parseDate(raw, fm.DateOrder)
		if msg != "" {
			return nil, msg
		}
		if msg := c.dateAllowed(f, d); msg != "" {
			return nil, msg
		}
		return d.Format("2006-01-02"), ""
	case kindTime:
		t, ok := parseTime(raw)
		if !ok {
			return nil, "Isn't a time."
		}
		return t, ""
	case kindEmail:
		if !reEmail.MatchString(raw) {
			return nil, "Isn't an email address."
		}
		return raw, ""
	case kindPhone:
		if f.Props["phone_type"] != "US" {
			return raw, ""
		}
		return cleanUSPhone(raw)
	case kindSSN:
		d := digitsOnly(raw)
		if len(d) != 9 || strings.ContainsAny(strings.ToLower(raw), "abcdefghijklmnopqrstuvwxyz") {
			return nil, "Needs 9 digits."
		}
		// Apricot refuses numbers that can't be real SSNs (987-65-4321 was refused, verified).
		if a := d[:3]; a == "000" || a == "666" || a[0] == '9' || d[3:5] == "00" || d[5:] == "0000" {
			return nil, "Isn't a valid Social Security Number."
		}
		return d, ""
	case kindZip:
		z, msg := cleanZip(raw)
		if msg != "" {
			return nil, msg
		}
		return z, ""
	case kindState:
		if len(raw) == 2 {
			return strings.ToUpper(raw), ""
		}
		return raw, ""
	case kindChoice:
		opt, ok, empty := c.resolveOption(f, fm, raw)
		if empty {
			return nil, ""
		}
		if !ok {
			// A field that accepts other answers takes the value as it's written (verified: Apricot
			// stores it as sent).
			if f.Props["allow_other"] == "1" {
				return raw, ""
			}
			return nil, "Isn't one of the options."
		}
		return opt, ""
	}
	return nil, "The toolkit can't fill this field."
}

// resolveOption finds the option a spreadsheet value stands for. Apricot needs the option's exact
// text: dropdowns that allow "Other" store anything they're sent, so "spanish" would become a new
// value next to "Spanish".
func (c *converter) resolveOption(f FieldInfo, fm FieldMap, raw string) (option string, ok, empty bool) {
	if to, has := fm.Values[looseKey(raw)]; has {
		if to == "" {
			return "", false, true
		}
		return to, true, false
	}
	if o, has := optionText(f, raw); has {
		return o, true, false
	}
	var found []string
	for _, o := range f.Options {
		if looseKey(o.Value) == looseKey(raw) {
			found = append(found, o.Value)
		}
	}
	if len(found) == 1 {
		return found[0], true, false
	}
	return "", false, false
}

// splitAnswers splits a cell like "Food, Clothing" into options. Options that contain the separator
// (for example "$20,000 - $49,999") are matched whole first, so they aren't cut in two.
func (c *converter) splitAnswers(f FieldInfo, fm FieldMap, raw string) (picked, bad []string) {
	sep := fm.Separator
	var pieces []string
	if sep == "\n" {
		pieces = strings.FieldsFunc(raw, func(r rune) bool { return r == '\n' || r == '\r' })
	} else {
		pieces = strings.Split(raw, sep)
	}
	join := sep
	if sep == "\n" {
		join = "\n"
	}
	seen := map[string]bool{}
	for i := 0; i < len(pieces); {
		took := false
		for j := len(pieces); j > i+1; j-- {
			candidate := strings.TrimSpace(strings.Join(pieces[i:j], join))
			if opt, ok, _ := c.resolveOption(f, fm, candidate); ok {
				if !seen[opt] {
					seen[opt] = true
					picked = append(picked, opt)
				}
				i, took = j, true
				break
			}
		}
		if took {
			continue
		}
		piece := strings.TrimSpace(pieces[i])
		i++
		if piece == "" {
			continue
		}
		opt, ok, empty := c.resolveOption(f, fm, piece)
		if !ok && !empty && f.Props["allow_other"] == "1" {
			opt, ok = piece, true // an "Other" answer, as it's written
		}
		switch {
		case empty:
		case ok:
			if !seen[opt] {
				seen[opt] = true
				picked = append(picked, opt)
			}
		default:
			bad = append(bad, piece)
		}
	}
	// Send answers in the field's option order; anything else (allowed "Other" answers) goes last.
	pos := map[string]int{}
	for i, o := range f.Options {
		pos[o.Value] = i
	}
	sort.SliceStable(picked, func(a, b int) bool {
		pa, oka := pos[picked[a]]
		pb, okb := pos[picked[b]]
		if !oka {
			pa = math.MaxInt
		}
		if !okb {
			pb = math.MaxInt
		}
		return pa < pb
	})
	return picked, bad
}

func addressPartName(p string) string {
	switch p {
	case "line1":
		return "first address line"
	case "line2":
		return "second address line"
	case "zip":
		return "zip code"
	}
	return p
}

// splitName splits "Jane Q Doe" or "Doe, Jane Q". Middle names go in the middle part.
func splitName(s, order string) map[string]string {
	out := map[string]string{}
	if order == "last_first" {
		last, rest, found := strings.Cut(s, ",")
		if !found {
			// "Doe Jane": the first word is the last name.
			words := strings.Fields(s)
			if len(words) == 0 {
				return out
			}
			last, rest = words[0], strings.Join(words[1:], " ")
		}
		out["last"] = strings.TrimSpace(last)
		words := strings.Fields(rest)
		if len(words) > 0 {
			out["first"] = words[0]
			out["middle"] = strings.Join(words[1:], " ")
		}
		return out
	}
	words := strings.Fields(s)
	switch len(words) {
	case 0:
	case 1:
		out["last"] = words[0]
	default:
		out["first"] = words[0]
		out["last"] = words[len(words)-1]
		out["middle"] = strings.Join(words[1:len(words)-1], " ")
	}
	return out
}

var reEmail = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

func digitsOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

var reExtension = regexp.MustCompile(`(?i)(ext\.?|x|#)\s*\d+\s*$`)

// cleanUSPhone: Apricot accepts 10 digits, and refuses +1 and extensions (verified). It stores what
// it's sent, so the toolkit sends one format.
func cleanUSPhone(raw string) (any, string) {
	if reExtension.MatchString(raw) {
		return nil, "Has an extension. Apricot doesn't accept extensions in US phone numbers."
	}
	d := digitsOnly(raw)
	if len(d) == 11 && d[0] == '1' {
		d = d[1:]
	}
	if len(d) != 10 {
		return nil, "Needs 10 digits for a US phone number."
	}
	return d[0:3] + "-" + d[3:6] + "-" + d[6:], ""
}

// cleanZip accepts 5 or 9 digits. Excel drops leading zeros from zip codes like 02134, so 4 and 8
// digits get the zero back.
func cleanZip(raw string) (string, string) {
	if strings.ContainsAny(strings.ToLower(raw), "abcdefghijklmnopqrstuvwxyz") {
		return "", "Needs 5 or 9 digits."
	}
	d := digitsOnly(raw)
	if len(d) == 4 || len(d) == 8 {
		d = "0" + d
	}
	switch len(d) {
	case 5:
		return d, ""
	case 9:
		return d[:5] + "-" + d[5:], ""
	}
	return "", "Needs 5 or 9 digits."
}

// parseNumber reads 1,234.50, $1,234.50, -12 and (12).
func parseNumber(raw string) (float64, bool) {
	s := strings.TrimSpace(raw)
	neg := false
	if strings.HasPrefix(s, "(") && strings.HasSuffix(s, ")") {
		neg, s = true, s[1:len(s)-1]
	}
	s = strings.NewReplacer("$", "", "€", "", "£", "", ",", "", " ", "", " ", "").Replace(s)
	if strings.HasPrefix(s, "-") {
		neg, s = !neg, s[1:]
	}
	if s == "" {
		return 0, false
	}
	n, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsInf(n, 0) || math.IsNaN(n) {
		return 0, false
	}
	if neg {
		n = -n
	}
	return n, true
}

var (
	reISODate   = regexp.MustCompile(`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$`)
	reShortDate = regexp.MustCompile(`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$`)
	reSerial    = regexp.MustCompile(`^\d{5}(\.\d+)?$`)
	months      = map[string]int{"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "sept": 9, "oct": 10, "nov": 11, "dec": 12}
	reWordDate1 = regexp.MustCompile(`^(\d{1,2})[ -]([A-Za-z]+)\.?[ ,-]*(\d{4})$`)                 // 4 Mar 2010
	reWordDate2 = regexp.MustCompile(`^([A-Za-z]+)\.?[ -](\d{1,2})(?:st|nd|rd|th)?,?[ -](\d{4})$`) // March 4, 2010
)

// parseDate reads the date formats customers' spreadsheets use. dateOrder decides 03/04/2010.
func parseDate(raw, dateOrder string) (time.Time, string) {
	s := strings.TrimSpace(raw)
	mk := func(y, m, d int) (time.Time, string) {
		if m < 1 || m > 12 || d < 1 || d > 31 {
			return time.Time{}, "Isn't a real date."
		}
		t := time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC)
		if t.Day() != d { // 30 February rolls over to March
			return time.Time{}, "Isn't a real date."
		}
		if y < 1400 || y > 9999 {
			return time.Time{}, "Isn't a real date."
		}
		return t, ""
	}
	if m := reISODate.FindStringSubmatch(s); m != nil {
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		d, _ := strconv.Atoi(m[3])
		return mk(y, mo, d)
	}
	if m := reShortDate.FindStringSubmatch(s); m != nil {
		a, _ := strconv.Atoi(m[1])
		b, _ := strconv.Atoi(m[2])
		y, _ := strconv.Atoi(m[3])
		if len(m[3]) == 2 {
			y += 1900
			if y+100 <= time.Now().Year() {
				y += 100
			}
		}
		order := dateOrder
		if order == "" {
			switch {
			case a > 12 && b <= 12:
				order = "dmy"
			case b > 12 && a <= 12:
				order = "mdy"
			case a == b:
				order = "mdy"
			default:
				return time.Time{}, "Could be month/day or day/month. Choose the date order for this column."
			}
		}
		if order == "dmy" {
			a, b = b, a
		}
		return mk(y, a, b)
	}
	if m := reWordDate1.FindStringSubmatch(s); m != nil {
		if mo, ok := monthNumber(m[2]); ok {
			d, _ := strconv.Atoi(m[1])
			y, _ := strconv.Atoi(m[3])
			return mk(y, mo, d)
		}
	}
	if m := reWordDate2.FindStringSubmatch(s); m != nil {
		if mo, ok := monthNumber(m[1]); ok {
			d, _ := strconv.Atoi(m[2])
			y, _ := strconv.Atoi(m[3])
			return mk(y, mo, d)
		}
	}
	// An Excel date number, as it arrives from a CSV export: days since 30 December 1899.
	if reSerial.MatchString(s) {
		n, _ := strconv.ParseFloat(s, 64)
		if n >= 1 && n < 2958466 {
			t := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC).AddDate(0, 0, int(n))
			return t, ""
		}
	}
	return time.Time{}, "Isn't a date."
}

func monthNumber(s string) (int, bool) {
	s = strings.ToLower(s)
	if m, ok := months[s]; ok {
		return m, true
	}
	if len(s) >= 3 {
		if m, ok := months[s[:3]]; ok && strings.HasPrefix(fullMonth(m), s) {
			return m, true
		}
	}
	return 0, false
}

func fullMonth(m int) string { return strings.ToLower(time.Month(m).String()) }

// dateAllowed applies the field's earliest_allowed and latest_allowed settings.
func (c *converter) dateAllowed(f FieldInfo, d time.Time) string {
	today := time.Date(c.today.Year(), c.today.Month(), c.today.Day(), 0, 0, 0, 0, time.UTC)
	limit := func(kind, custom string) (time.Time, bool) {
		switch f.Props[kind] {
		case "today":
			return today, true
		case "custom":
			if t, err := time.Parse("2006-01-02", f.Props[custom]); err == nil {
				return t, true
			}
		}
		return time.Time{}, false
	}
	if t, ok := limit("latest_allowed", "latest_custom_date"); ok && d.After(t) {
		if f.Props["latest_allowed"] == "today" {
			return "Is in the future. This field doesn't allow future dates."
		}
		return fmt.Sprintf("Is after %s, the latest date this field allows.", t.Format("2006-01-02"))
	}
	if t, ok := limit("earliest_allowed", "earliest_custom_date"); ok && d.Before(t) {
		if f.Props["earliest_allowed"] == "today" {
			return "Is in the past. This field only allows today or later."
		}
		return fmt.Sprintf("Is before %s, the earliest date this field allows.", t.Format("2006-01-02"))
	}
	if f.TypeID == 92 {
		if y, err := strconv.Atoi(f.Props["min_year"]); err == nil && d.Year() < y {
			return fmt.Sprintf("Is before %d, the earliest year this field allows.", y)
		}
		if y, err := strconv.Atoi(f.Props["max_year"]); err == nil && y > 0 && d.Year() > y {
			return fmt.Sprintf("Is after %d, the latest year this field allows.", y)
		}
	}
	return ""
}

var (
	reTime24 = regexp.MustCompile(`^(\d{1,2}):(\d{2})(?::(\d{2}))?$`)
	reTime12 = regexp.MustCompile(`(?i)^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*([ap])\.?\s*m?\.?$`)
	reTimeTS = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})(?::(\d{2}))?`)
)

// parseTime returns HH:MM:SS. Apricot stored "2:30 PM" as 02:30:00, so 12-hour times are always
// converted here, never sent as they are.
func parseTime(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	h, m, sec := -1, 0, 0
	if x := reTime12.FindStringSubmatch(s); x != nil {
		h, _ = strconv.Atoi(x[1])
		m, _ = strconv.Atoi(x[2])
		sec, _ = strconv.Atoi(x[3])
		if h < 1 || h > 12 {
			return "", false
		}
		pm := strings.EqualFold(x[4], "p")
		if h == 12 {
			h = 0
		}
		if pm {
			h += 12
		}
	} else if x := reTime24.FindStringSubmatch(s); x != nil {
		h, _ = strconv.Atoi(x[1])
		m, _ = strconv.Atoi(x[2])
		sec, _ = strconv.Atoi(x[3])
	} else if x := reTimeTS.FindStringSubmatch(s); x != nil {
		h, _ = strconv.Atoi(x[1])
		m, _ = strconv.Atoi(x[2])
		sec, _ = strconv.Atoi(x[3])
	} else if n, err := strconv.ParseFloat(s, 64); err == nil && n >= 0 && n < 1 && strings.Contains(s, ".") {
		// An Excel time as a fraction of a day, as it arrives from a CSV export.
		total := int(math.Round(n * 86400))
		h, m, sec = total/3600, total/60%60, total%60
	}
	if h < 0 || h > 23 || m > 59 || sec > 59 {
		return "", false
	}
	return fmt.Sprintf("%02d:%02d:%02d", h, m, sec), true
}

// rowFiles returns the file names or paths a row gives for each mapped file field.
func (c *converter) rowFiles(row []string) map[int]string {
	out := map[int]string{}
	for _, fm := range c.mapping.Fields {
		if c.kinds[fm.FieldID] != kindFile || fm.Column == nil || *fm.Column >= len(row) {
			continue
		}
		if v := strings.TrimSpace(row[*fm.Column]); v != "" && !c.empty[strings.ToLower(v)] {
			out[fm.FieldID] = v
		}
	}
	return out
}

// recordID reads an updating row's record ID: a whole number.
func (c *converter) recordID(row []string) (int, *ValueProblem) {
	if c.mapping.RecordID == nil {
		return 0, &ValueProblem{FieldID: recordIDField, Message: "No record ID column is chosen."}
	}
	n := *c.mapping.RecordID
	v := ""
	if n >= 0 && n < len(row) {
		v = strings.TrimSpace(row[n])
	}
	if v == "" {
		return 0, &ValueProblem{FieldID: recordIDField, Message: "The record ID is empty."}
	}
	v = strings.TrimSuffix(v, ".0") // a number that went through Excel
	id, err := strconv.Atoi(v)
	if err != nil || id <= 0 {
		return 0, &ValueProblem{FieldID: recordIDField, Value: v, Message: "Isn't a record ID. Record IDs are whole numbers."}
	}
	return id, nil
}
