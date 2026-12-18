// Package formkit builds the Apricot Form Designer's form_data for a form. The toolkit's server
// (alpha_forms.go) and the form builder skill's program (cmd/apricot-forms) both use it.
// src/formkit/formdata.ts is the same in TypeScript, for pages in the browser: TestFormkitParity and
// tests/formkit-parity.test.ts keep the two in step.
package formkit

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
)

// Error is a problem with what was asked for (the server answers 400 with its message).
type Error struct{ Msg string }

func (e *Error) Error() string { return e.Msg }

func fail(msg string) *Error { return &Error{Msg: msg} }

// NewGUID makes a random (version 4) GUID.
var NewGUID = func() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	h := hex.EncodeToString(b)
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:32]
}

// Stringify writes a JSON value as text.
func Stringify(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case json.Number:
		return x.String()
	case bool:
		return strconv.FormatBool(x)
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	default:
		return fmt.Sprint(x)
	}
}

type FormField struct {
	Label     string   `json:"label"`
	Type      int      `json:"type"`
	Required  bool     `json:"required"`
	Duplicate bool     `json:"duplicate"`
	Options   []string `json:"options,omitempty"`
	// The field's GUID, chosen by the page so other fields (calculations) can point at it. A new one
	// is made when it's missing or not a GUID.
	GUID string `json:"guid,omitempty"`
	// Where the field sits in its section's grid. Fields in one row show side by side.
	Row int `json:"row"`
	Col int `json:"col"`
	// The settings every field has. Nil: searchable, and the form's first field in Quick View.
	Settings *FieldSettings `json:"settings,omitempty"`
	// The field type's own settings (special properties), by name. They replace the defaults the
	// designer's panel has.
	Props map[string]any `json:"props,omitempty"`
}

type FieldSettings struct {
	Searchable   bool   `json:"searchable"`
	QuickView    bool   `json:"quickView"`
	Hidden       bool   `json:"hidden"`
	ReadOnly     bool   `json:"readOnly"`
	ClearOnCopy  bool   `json:"clearOnCopy"`
	Restricted   bool   `json:"restricted"`
	Tooltip      string `json:"tooltip"`
	ReferenceTag string `json:"referenceTag"`
	ExternalID   string `json:"externalId"`
}

// MaxColumns is the most fields the designer puts in one row (section.js maxColumns).
const MaxColumns = 9

type Section struct {
	Name   string      `json:"name"`
	Fields []FormField `json:"fields"`
}

type FieldMatch struct {
	Label   string `json:"label"`
	Section string `json:"section"`
	Type    int    `json:"type"`
	GUID    string `json:"guid"`
	// The designer's index for the field in this draft (addfield's field_id).
	Index int `json:"index"`
	// A required field with parts (Address Lookup): its parts are required too (field.js). Only
	// require_ settings change, so it does nothing for fields without them.
	RequireParts bool `json:"requireParts,omitempty"`
	// Settings chosen for this field, applied over the panel's defaults.
	Props map[string]any `json:"props,omitempty"`
	ID    int            `json:"id,omitempty"`
}

// The field types the Alpha page offers (IDs from the designer's field palette).
var FieldTypes = map[int]string{
	1: "Text", 2: "Numeric", 3: "Append Only", 4: "Multi-Line", 5: "Name", 6: "Address", 7: "Website", 8: "State", 9: "Zip", 11: "Email",
	13: "Decimal", 14: "Currency", 16: "Social Security Number", 17: "Date", 19: "Phone", 22: "Dropdown", 23: "Multi-Select Dropdown",
	24: "Radio Button", 26: "Checkbox", 27: "Label", 28: "Label (HTML)", 29: "Attach Doc", 30: "Time", 31: "Milestones/Goals",
	32: "Scheduler", 38: "Link", 40: "Email Trigger", 45: "Calculation (+) Add", 46: "Calculation (-) Subtract",
	47: "Calculation (×) Multiply", 48: "Calculation (÷) Divide", 49: "Dynamic Dropdown", 50: "Dynamic Checkboxes",
	56: "Calculation Date After", 57: "Calculation Date Before", 58: "Calculation Date Difference", 61: "Signature",
	62: "Likert Scale", 64: "Auto Populate", 67: "User Creation", 68: "Calculation Round", 69: "Address Lookup", 70: "Record Lock",
	72: "Image", 75: "Address Global Lookup", 76: "Masked Dropdown", 77: "Masked Radio Button", 88: "User List",
	89: "Dynamic Number", 91: "Dynamic Text", 92: "Dropdown Date", 93: "Calculation Time Difference",
	100: "Universal Address Lookup", 101: "Smart List", 102: "Attach Docs - Multiple",
}

// OptionStyle is how a type's options are written: "plain" ("Yes"), "paired" ("Yes|1": a label
// and the value Apricot stores, from fieldoption.js), or "milestones" (always 10, valued 10 down to 1).
func OptionStyle(t int) string {
	switch t {
	case 22, 23, 24, 26:
		return "plain"
	case 62, 76, 77:
		return "paired"
	case 31:
		return "milestones"
	}
	return ""
}

func HasOptions(t int) bool { return OptionStyle(t) != "" }

// Fields that hold no value of their own (labels, files, triggers, locks) can't be required,
// searched, in Quick View or part of the duplicate check.
func HoldsValue(t int) bool {
	switch t {
	case 27, 28, 29, 40, 67, 70, 72, 102:
		return false
	}
	return true
}

var GUIDRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// IsFieldRef: settings whose value is another field's GUID on this form: the calculations' inputs
// (calc_field_0, calc_field, calc_field_date, calc_field_span …) and Auto Populate's link.
func IsFieldRef(prop string) bool {
	return strings.HasPrefix(prop, "calc_field") || prop == "linking_field_guid"
}

// Tier2NoDuplicate: field types that can't have a duplicate check on a Tier 2 form (form.js
// nondupecheck_t2_field_type_ids).
var Tier2NoDuplicate = map[int]bool{3: true, 4: true, 26: true, 27: true, 28: true, 29: true, 32: true, 40: true, 45: true, 46: true, 47: true, 48: true,
	56: true, 57: true, 58: true, 61: true, 68: true, 69: true, 70: true, 72: true, 75: true, 93: true}

func CleanSections(in []Section) ([]Section, error) {
	out := []Section{}
	for _, s := range in {
		fields := []FormField{}
		for _, f := range s.Fields {
			f.Label = strings.TrimSpace(f.Label)
			if f.Label == "" {
				continue
			}
			if f.Type == 0 {
				f.Type = 1
			}
			if _, ok := FieldTypes[f.Type]; !ok {
				return nil, fail(fmt.Sprintf("Field type %d isn't offered yet.", f.Type))
			}
			opts, err := CleanOptions(f)
			if err != nil {
				return nil, err
			}
			f.Options = opts
			if !HoldsValue(f.Type) {
				f.Required, f.Duplicate = false, false
			}
			fields = append(fields, f)
		}
		if len(fields) == 0 {
			continue
		}
		// Rows and columns in order, with any gaps closed: 0, 1, 2 …
		sort.SliceStable(fields, func(i, j int) bool {
			if fields[i].Row != fields[j].Row {
				return fields[i].Row < fields[j].Row
			}
			return fields[i].Col < fields[j].Col
		})
		row, col, last := -1, 0, -1<<31
		for i := range fields {
			if fields[i].Row != last {
				row, col, last = row+1, 0, fields[i].Row
			} else {
				col++
			}
			if col >= MaxColumns {
				return nil, fail(fmt.Sprintf("A row can have up to %d fields.", MaxColumns))
			}
			fields[i].Row, fields[i].Col = row, col
		}
		s.Name = strings.TrimSpace(s.Name)
		if s.Name == "" {
			s.Name = "Main"
		}
		s.Fields = fields
		out = append(out, s)
	}
	if len(out) == 0 {
		return nil, fail("Add at least one field.")
	}
	// Every field's GUID: kept when the page chose a good one, so references to it hold.
	seen := map[string]bool{}
	for si := range out {
		for fi := range out[si].Fields {
			f := &out[si].Fields[fi]
			if !GUIDRe.MatchString(f.GUID) || seen[strings.ToLower(f.GUID)] {
				f.GUID = NewGUID()
			}
			seen[strings.ToLower(f.GUID)] = true
		}
	}
	// A calculation or Auto Populate must point at a field on this form.
	for _, sec := range out {
		for _, f := range sec.Fields {
			for k, v := range f.Props {
				if s, _ := v.(string); IsFieldRef(k) && s != "" && !seen[strings.ToLower(s)] {
					return nil, fail(fmt.Sprintf("%s points at a field that isn't on the form.", f.Label))
				}
			}
		}
	}
	return out, nil
}

// CleanOptions writes a field's options the way the designer does (fieldoption.js): plain labels
// without "|", "label|value" pairs, or Milestones/Goals' ten labels valued 10 down to 1.
func CleanOptions(f FormField) ([]string, error) {
	noPipe := func(s string) string { return strings.TrimSpace(strings.ReplaceAll(s, "|", " ")) }
	switch OptionStyle(f.Type) {
	case "plain":
		out := []string{}
		for _, o := range f.Options {
			if o = noPipe(o); o != "" {
				out = append(out, o)
			}
		}
		if len(out) == 0 {
			return nil, fail(fmt.Sprintf("%s needs at least one option.", f.Label))
		}
		return out, nil
	case "paired":
		out := []string{}
		for _, o := range f.Options {
			label, value, _ := strings.Cut(o, "|")
			label, value = noPipe(label), noPipe(value)
			if label == "" && value == "" {
				continue
			}
			if label == "" || value == "" {
				return nil, fail(fmt.Sprintf("Each option of %s needs a label and a value.", f.Label))
			}
			out = append(out, label+"|"+value)
		}
		if len(out) == 0 {
			return nil, fail(fmt.Sprintf("%s needs at least one option.", f.Label))
		}
		return out, nil
	case "milestones":
		out := make([]string, 10)
		for i := range out {
			label := ""
			if i < len(f.Options) {
				label = noPipe(f.Options[i])
			}
			out[i] = fmt.Sprintf("%s|%d", label, 10-i)
		}
		return out, nil
	}
	return nil, nil
}

// RequireParts marks a required Name or Address field's parts as required, as the designer does.
func RequireParts(props []map[string]any) {
	for _, p := range props {
		t, _ := p["type"].(string)
		if strings.HasPrefix(t, "require_") {
			if t == "require_country" || t == "require_neighborhood" || t == "require_line2" {
				p["value"] = 0
			} else {
				p["value"] = 1
			}
		}
	}
}

func IsOne(v any) bool {
	switch x := v.(type) {
	case int:
		return x == 1
	case float64:
		return x == 1
	case string:
		return x == "1"
	case bool:
		return x
	}
	return false
}

// ApplyProps puts the field's own choices over the panel's defaults, the same way as the
// Apricot-tab script (send.tsx ApplyProps): a required field's parts required (field.js, for
// Address Lookup), then the chosen settings, then any required part shown (field.js).
func ApplyProps(props []map[string]any, f FieldMatch) []map[string]any {
	if f.RequireParts {
		RequireParts(props)
	}
	// In name order, so the same design always gives the same form_data.
	keys := make([]string, 0, len(f.Props))
	for k := range f.Props {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		v := f.Props[k]
		found := false
		for _, p := range props {
			if p["type"] == k {
				p["value"], found = v, true
			}
		}
		if !found {
			props = append(props, map[string]any{"field_id": strconv.Itoa(f.Index), "type": k, "value": v})
		}
	}
	for _, p := range props {
		t := p["type"].(string)
		if strings.HasPrefix(t, "require_") && IsOne(p["value"]) {
			show := "show_" + strings.TrimPrefix(t, "require_")
			for _, q := range props {
				if q["type"] == show {
					q["value"] = 1
				}
			}
		}
	}
	return props
}

// FieldByGUID finds a field in form_data.
func FieldByGUID(formData map[string]any, guid string) map[string]any {
	for _, s := range formData["sections"].([]any) {
		for _, f := range s.(map[string]any)["fields"].([]any) {
			if fm := f.(map[string]any); fm["guid"] == guid {
				return fm
			}
		}
	}
	return nil
}

// TextProps are a Text field's properties, as captured. Used for Text fields when addfield is skipped.
func TextProps(index int) []map[string]any {
	p := func(kind string, value any) map[string]any {
		return map[string]any{"field_id": strconv.Itoa(index), "type": kind, "value": value}
	}
	return []map[string]any{p("restricted_description", ""), p("secure_field", 0), p("field-width", ""), p("default_value", ""), p("char_limit", ""), p("hint", "")}
}

// FormProps: the form-level settings the page can set, by form_data name. kind is how the value is
// sent: flag (0/1), text, number (as text, like the designer's input), choice (one of the values, as
// text), field (a field's GUID). tier2: only Tier 2 forms have it. The labels and choices are in
// layout.ts (FORM_SETTINGS); they come from the designer's Form Properties panel (formdesign/formproperties).
var FormProps = map[string]struct {
	kind    string
	tier2   bool
	choices []string
}{
	"description":              {kind: "text"},
	"is_hidden":                {kind: "flag"},
	"use_linked_search":        {kind: "flag"},
	"can_copy":                 {kind: "flag"},
	"is_reporting_data_source": {kind: "flag"},
	"form_logic_enabled":       {kind: "flag"},
	"allow_draft_records":      {kind: "flag"},
	"is_visible_in_mobile":     {kind: "flag"},
	"is_qv_expanded":           {kind: "flag"},
	"exclude_from_ai_snapshot": {kind: "flag"},
	"program_assignment_type":  {kind: "choice", choices: []string{"0", "1", "2"}},
	"record_name_field_guid":   {kind: "field"},
	"is_bulk":                  {kind: "flag", tier2: true},
	"record_limit":             {kind: "number", tier2: true},
	"hide_from_docfolder":      {kind: "flag", tier2: true},
}

// RecordNameTypes: the field types the designer offers as the Record Name Field, when the field is
// required (form.js populateRecordNameFieldOptions). Record ID (36) and the dates (34) are always offered.
var RecordNameTypes = map[int]bool{}

func init() {
	for _, t := range []int{1, 2, 5, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 29, 30, 33, 34, 36, 37, 45, 46, 47, 48, 49, 50, 56, 57, 58, 60, 61, 62, 64, 68, 72, 76, 77, 78, 79, 89, 91, 92, 93} {
		RecordNameTypes[t] = true
	}
}

// FormPropInt reads a flag or number the page sent (JSON number, bool or text).
func FormPropInt(v any) (int, bool) {
	switch x := v.(type) {
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	case json.Number:
		n, err := x.Int64()
		return int(n), err == nil
	case int:
		return x, true
	case float64:
		return int(x), x == float64(int(x))
	case string:
		n, err := strconv.Atoi(strings.TrimSpace(x))
		return n, err == nil
	}
	return 0, false
}

// ApplyFormProps puts the form-level settings into form_data, and does what the designer does along
// with them: a Tier 2 form that allows copies or batch records has no duplicate checks, and a form
// visible in mobile allows drafts and shows its sections in mobile.
func ApplyFormProps(fd map[string]any, props map[string]any, tier2 bool, fields []FieldMatch) error {
	for key, v := range props {
		def, ok := FormProps[key]
		if !ok {
			return fail(fmt.Sprintf("The form setting %q isn't offered.", key))
		}
		if def.tier2 && !tier2 {
			continue
		}
		switch def.kind {
		case "text":
			fd[key] = strings.TrimSpace(Stringify(v))
		case "flag":
			n, ok := FormPropInt(v)
			if !ok || (n != 0 && n != 1) {
				return fail(fmt.Sprintf("The form setting %q must be on or off.", key))
			}
			fd[key] = n
		case "number":
			n, ok := FormPropInt(v)
			if !ok || n < 0 {
				return fail(fmt.Sprintf("The form setting %q must be 0 or more.", key))
			}
			fd[key] = strconv.Itoa(n)
		case "choice":
			c := Stringify(v)
			if !slices.Contains(def.choices, c) {
				return fail(fmt.Sprintf("The form setting %q can't be %q.", key, c))
			}
			fd[key] = c
		case "field":
			guid := Stringify(v)
			if guid == "" {
				continue // Record ID, as built
			}
			if sys := SystemFieldGUID(fd, guid); sys != "" {
				fd[key] = sys
				continue
			}
			ok := false
			for _, f := range fields {
				if f.GUID == guid {
					if !RecordNameTypes[f.Type] {
						return fail(fmt.Sprintf("%s can't be the Record Name Field: Apricot doesn't offer that field type.", f.Label))
					}
					if !FieldRequired(fd, guid) {
						return fail(fmt.Sprintf("%s can be the Record Name Field only if it's required.", f.Label))
					}
					ok = true
				}
			}
			if !ok {
				return fail("The Record Name Field isn't on the form.")
			}
			fd[key] = guid
		}
	}

	sections, _ := fd["sections"].([]any)
	if tier2 && (fd["can_copy"] == 1 || fd["is_bulk"] == 1) {
		for _, s := range sections {
			for _, f := range s.(map[string]any)["fields"].([]any) {
				f.(map[string]any)["is_duplicate"] = 0
			}
		}
	}
	if fd["is_visible_in_mobile"] == 1 {
		fd["allow_draft_records"] = 1
		for _, s := range sections {
			s.(map[string]any)["is_visible_in_mobile"] = 1
		}
	}
	return nil
}

// SystemFieldGUID: the GUID of a system field the Record Name Field can name ("system:record_id",
// "system:creation_date", "system:modification_date"), or "" for anything else.
func SystemFieldGUID(fd map[string]any, name string) string {
	label := map[string]string{"system:record_id": "Record ID", "system:creation_date": "Creation Date", "system:modification_date": "Modification Date"}[name]
	if label == "" {
		return ""
	}
	sections, _ := fd["sections"].([]any)
	if len(sections) == 0 {
		return ""
	}
	for _, f := range sections[len(sections)-1].(map[string]any)["fields"].([]any) {
		if fm := f.(map[string]any); fm["label"] == label {
			return fm["guid"].(string)
		}
	}
	return ""
}

func FieldRequired(fd map[string]any, guid string) bool {
	f := FieldByGUID(fd, guid)
	return f != nil && f["is_required"] == 1
}

// BuildFormData is the designer's form_data, with the value types it sends (some strings, some numbers).
// Index numbers: the 6 system fields are 0–5 and the form's own fields follow from 6, as in the designer.
// Section numbers as the designer gives them. A new draft already has section 1 (Main Section) and section 2
// (System Fields); each section added after that takes the next free number (form.js addSection, getMaxId),
// which /formdesign/addsection must be sent. A number the draft already has makes Apricot drop the request
// (seen 2026-12-16: ERR_HTTP2_PROTOCOL_ERROR on addsection with section_id 2).
const SystemSectionID = 2

// SectionID is the designer's number for the section at position si.
func SectionID(si int) int {
	if si == 0 {
		return 1
	}
	return si + 2
}

// AddedSectionIDs lists the sections to send to /formdesign/addsection, in order: every one after the first,
// apart from System Fields.
func AddedSectionIDs(formData map[string]any) []string {
	secs, _ := formData["sections"].([]any)
	out := []string{}
	for i := 1; i < len(secs)-1; i++ {
		if s, ok := secs[i].(map[string]any); ok {
			out = append(out, fmt.Sprint(s["index_id"]))
		}
	}
	return out
}

func BuildFormData(name, stateID string, parentID int, parentGUID string, sortOrder int, sections []Section) (map[string]any, []FieldMatch) {
	b := func(v bool) int {
		if v {
			return 1
		}
		return 0
	}
	field := func(index, section int, typeID int, sort, label string, extra map[string]any, props []map[string]any) map[string]any {
		f := map[string]any{
			"index_id": strconv.Itoa(index), "section_id": strconv.Itoa(section), "field_type_id": strconv.Itoa(typeID), "sort_order": sort, "label": label,
			"active": 1, "is_required": 0, "is_searchable": 0, "is_duplicate": 0, "is_quick_view": 0, "is_hidden": 0, "is_readonly": 0,
			"is_clear_on_copy": 0, "is_restricted": 0, "tooltip": "", "guid": NewGUID(), "reference_tag": "", "external_id": "",
			"designer_restriction": "0", "is_ds_field": false, "is_ds_locked": false, "is_ds_lock_bypassed": false,
			"field_options": []any{}, "special_properties": props, "field_filters": []any{},
		}
		for k, v := range extra {
			f[k] = v
		}
		return f
	}
	section := func(index int, name string, sort any, folded int, fields []any) map[string]any {
		return map[string]any{
			"index_id": strconv.Itoa(index), "form_id": "", "name": name, "sort_order": sort, "start_folded": folded, "is_hidden": 0,
			"is_visible_in_mobile": 0, "active": 1, "display_style": "1", "reference_tag": "", "external_id": "",
			"designer_restriction": "0", "is_registration": "", "guid": NewGUID(), "fields": fields,
		}
	}

	matches := []FieldMatch{}
	out := []any{}
	index, optionIndex, first := 6, 1, true
	for si, s := range sections {
		sectionIndex := SectionID(si)
		fields := []any{}
		for _, f := range s.Fields {
			props := []map[string]any{}
			if f.Type == 1 {
				props = TextProps(index)
			}
			holds := HoldsValue(f.Type)
			dupe := f.Duplicate && !(parentID > 0 && Tier2NoDuplicate[f.Type])
			flags := map[string]any{"is_required": b(f.Required), "is_duplicate": b(dupe), "is_searchable": b(holds), "is_quick_view": b(first && holds)}
			if st := f.Settings; st != nil {
				flags["is_searchable"], flags["is_quick_view"], flags["is_hidden"], flags["is_readonly"] = b(st.Searchable && holds), b(st.QuickView && holds), b(st.Hidden), b(st.ReadOnly)
				flags["is_clear_on_copy"], flags["is_restricted"] = b(st.ClearOnCopy), b(st.Restricted)
				flags["tooltip"], flags["reference_tag"], flags["external_id"] = st.Tooltip, st.ReferenceTag, st.ExternalID
			}
			match := FieldMatch{Label: f.Label, Section: s.Name, Type: f.Type, Index: index, RequireParts: f.Required && f.Type == 69, Props: f.Props}
			// "row.column", the column in two digits, as the designer writes it (section.js _calculateSortOrder).
			x := field(index, sectionIndex, f.Type, fmt.Sprintf("%d.%02d", f.Row, f.Col), f.Label, flags, ApplyProps(props, match))
			if f.GUID != "" {
				x["guid"] = f.GUID
			}
			if holds {
				first = false
			}
			opts := []any{}
			for oi, o := range f.Options {
				opts = append(opts, map[string]any{"index_id": strconv.Itoa(optionIndex), "field_id": strconv.Itoa(index), "value": o, "sort_order": oi, "external_id": nil})
				optionIndex++
			}
			x["field_options"] = opts
			fields = append(fields, x)
			match.GUID = x["guid"].(string)
			matches = append(matches, match)
			index++
		}
		out = append(out, section(sectionIndex, s.Name, strconv.Itoa(si), 0, fields))
	}

	system := []struct {
		typeID int
		label  string
	}{{36, "Record ID"}, {34, "Modification Date"}, {35, "Modified By"}, {34, "Creation Date"}, {35, "Created By"}, {95, "Assigned Programs"}}
	sysFields := []any{}
	recordIDGUID := ""
	systemIndex := SystemSectionID
	for i, s := range system {
		x := field(i, systemIndex, s.typeID, fmt.Sprintf("0.%02d", i), s.label, nil,
			[]map[string]any{{"field_id": strconv.Itoa(i), "type": "restricted_description", "value": ""}})
		if i == 0 {
			recordIDGUID = x["guid"].(string)
		}
		sysFields = append(sysFields, x)
	}
	out = append(out, section(systemIndex, "System Fields", len(sections), 1, sysFields))

	return map[string]any{
		"id": "", "parent_id": strconv.Itoa(parentID), "name": name, "description": "", "active": "1", "is_bulk": 0, "restricted": "0",
		"sort_order": strconv.Itoa(sortOrder), "state_id": stateID, "is_qv_expanded": 0, "reference_tag": "", "is_hidden": 0,
		"use_linked_search": 1, "can_copy": 0, "form_logic_enabled": 0, "aff_type": "", "record_limit": 0, "guest_access": "0",
		"hide_from_docfolder": 0, "program_assignment_type": "0", "record_name_field_guid": recordIDGUID, "is_reporting_data_source": 0,
		"designer_restriction": "0", "external_id": "", "manually_mapped": "0", "max_fields": "0", "guid": NewGUID(), "parent_guid": parentGUID,
		"allow_draft_records": 0, "is_visible_in_mobile": 0, "exclude_from_ai_snapshot": 0,
		"sections": out,
		"rules":    []any{},
	}, matches
}

// ApplyRules puts the form logic rules into form_data, as the designer's rule.js, rulecondition.js and
// ruleaction.js send them for a new form (formdata.ts applyRules). Conditions and actions are numbered across
// the whole form. A field or section a rule shows starts hidden, and form logic is turned on.
func ApplyRules(fd map[string]any, rules []Rule) error {
	if len(rules) == 0 {
		return nil
	}
	secs, _ := fd["sections"].([]any)
	own := []map[string]any{}
	for i, s := range secs {
		if m, ok := s.(map[string]any); ok && i < len(secs)-1 {
			own = append(own, m)
		}
	}
	fields := map[string]map[string]any{}
	for _, s := range own {
		fl, _ := s["fields"].([]any)
		for _, f := range fl {
			if m, ok := f.(map[string]any); ok {
				fields[strings.ToLower(Stringify(m["guid"]))] = m
			}
		}
	}
	anyComparison := map[string]bool{}
	for _, list := range Comparisons {
		for _, c := range list {
			anyComparison[c] = true
		}
	}
	formID := Stringify(fd["id"])
	names := map[string]bool{}
	condN, actN := 0, 0
	out := []any{}
	for ri, r := range rules {
		name := strings.TrimSpace(r.Name)
		if name == "" {
			return fail("A rule has no name.")
		}
		if names[designerName(name)] {
			return fail(fmt.Sprintf("Two rules are named \"%s\".", name))
		}
		names[designerName(name)] = true
		if len(r.Conditions) == 0 {
			return fail(fmt.Sprintf("Rule \"%s\" has no conditions.", name))
		}
		if len(r.Actions) == 0 {
			return fail(fmt.Sprintf("Rule \"%s\" does nothing.", name))
		}
		logicIn := r.Logic
		if logicIn == "" {
			logicIn = joinLogic(len(r.Conditions), false)
		}
		logic, ok := NormalizeLogic(logicIn, len(r.Conditions))
		if !ok {
			return fail(fmt.Sprintf("Rule \"%s\": the logic \"%s\" isn't valid.", name, r.Logic))
		}
		ruleID := strconv.Itoa(ri + 1)
		field := func(guid string) (map[string]any, error) {
			f := fields[strings.ToLower(guid)]
			if f == nil {
				return nil, fail(fmt.Sprintf("Rule \"%s\" points at a field that isn't on the form.", name))
			}
			if props, ok := f["special_properties"].([]map[string]any); ok {
				for _, p := range props {
					if p["type"] == "secure_field" && IsOne(p["value"]) {
						return nil, fail(fmt.Sprintf("Rule \"%s\": %s is a secure field. Apricot doesn't allow secure fields in form logic.", name, Stringify(f["label"])))
					}
				}
			}
			return f, nil
		}
		conds := []any{}
		for ci, c := range r.Conditions {
			f, err := field(c.Field)
			if err != nil {
				return err
			}
			if !anyComparison[c.Op] {
				return fail(fmt.Sprintf("Rule \"%s\": \"%s\" isn't a comparison Apricot offers.", name, c.Op))
			}
			condN++
			inverse := 0
			if c.Not {
				inverse = 1
			}
			conds = append(conds, map[string]any{
				"index_id": strconv.Itoa(condN), "mouse_column": nil, "inverse": inverse, "comparison": c.Op, "condition_value": c.Value,
				"field_guid": f["guid"], "type": "field", "sort_order": ci + 1, "rule_id": ruleID, "form_id": formID,
			})
		}
		acts := []any{}
		for ai, a := range r.Actions {
			typ, guid := "field", ""
			if a.Section != "" {
				hits := []map[string]any{}
				for _, s := range own {
					if designerName(Stringify(s["name"])) == designerName(a.Section) {
						hits = append(hits, s)
					}
				}
				if len(hits) != 1 {
					return fail(fmt.Sprintf("Rule \"%s\" points at a section that isn't on the form.", name))
				}
				if !hasStr(SectionActions, a.Action) {
					return fail(fmt.Sprintf("Rule \"%s\": \"%s\" isn't an action on a section.", name, a.Action))
				}
				typ, guid = "section", Stringify(hits[0]["guid"])
				if a.Action == "unhide" {
					hits[0]["is_hidden"] = 1
				}
			} else {
				f, err := field(a.Field)
				if err != nil {
					return err
				}
				if !hasStr(FieldActions, a.Action) {
					return fail(fmt.Sprintf("Rule \"%s\": \"%s\" isn't an action on a field.", name, a.Action))
				}
				guid = Stringify(f["guid"])
				if a.Action == "unhide" {
					f["is_hidden"] = 1
				}
			}
			actN++
			acts = append(acts, map[string]any{
				"index_id": strconv.Itoa(actN), "rule_id": ruleID, "type": typ, "item_guid": guid, "mouse_column": nil, "item_action": a.Action,
				"sort_order": ai + 1, "lookuplist_id": "", "lookuplist_guid": "", "field_value": "", "set_value_field_id": nil,
			})
		}
		out = append(out, map[string]any{
			"index_id": ruleID, "name": name, "desc": "", "show_on_palette": 1, "condition_statement": logic, "form_id": formID, "sort_order": ri + 1,
			"rule_conditions": conds, "rule_actions": acts,
		})
	}
	fd["rules"] = out
	fd["form_logic_enabled"] = 1
	return nil
}
