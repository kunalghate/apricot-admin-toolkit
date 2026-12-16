package formkit

// A first spec from the capture script's output (a form read in another web system). A port of
// fromCapture in src/formkit/capture.ts; the capture script itself (data/capture.js) is built from there.

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
)

type CapturedOption struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

type CapturedField struct {
	Label       string           `json:"label"`
	Control     string           `json:"control"`
	InputType   string           `json:"inputType,omitempty"`
	Name        string           `json:"name,omitempty"`
	Required    bool             `json:"required,omitempty"`
	Multiple    bool             `json:"multiple,omitempty"`
	Options     []CapturedOption `json:"options,omitempty"`
	MaxLength   int              `json:"maxLength,omitempty"`
	Min         *string          `json:"min,omitempty"`
	Max         *string          `json:"max,omitempty"`
	Step        string           `json:"step,omitempty"`
	Pattern     string           `json:"pattern,omitempty"`
	Placeholder string           `json:"placeholder,omitempty"`
	HiddenNow   bool             `json:"hiddenNow,omitempty"`
	Section     string           `json:"section,omitempty"`
	Top         *float64         `json:"top,omitempty"`
	Left        *float64         `json:"left,omitempty"`
}

type Capture struct {
	Tool   string          `json:"tool"`
	Host   string          `json:"host,omitempty"`
	Title  string          `json:"title,omitempty"`
	Fields []CapturedField `json:"fields"`
	Notes  []string        `json:"notes,omitempty"`
}

// CaptureScript is the script staff paste into the other system's page.
func CaptureScript() string {
	b, err := data.ReadFile("data/capture.js")
	if err != nil {
		panic(err)
	}
	return string(b)
}

var (
	capPlaceholder = regexp.MustCompile(`(?i)^(|-+|--.*--|select( one| an? .*)?|please (select|choose).*|choose( one| an? .*)?|none selected|\(?select\)?|pick( one| an? .*)?)$`)
	capDots        = regexp.MustCompile(`\s*(\.{2,}|…)$`)
	capFirstWords  = regexp.MustCompile(`(?i)select|choose|pick|^\W*$`)
	capStaff       = regexp.MustCompile(`\b(case ?manager|case ?worker|caseworker|staff|worker|counselor|counsellor|advocate|navigator|assigned to|coordinator)\b`)
	capEmail       = regexp.MustCompile(`\be-?mail\b`)
	capPhone       = regexp.MustCompile(`\b(phone|mobile|cell|telephone)\b`)
	capDate        = regexp.MustCompile(`\b(date|dob|birth)\b`)
	capURL         = regexp.MustCompile(`\b(website|url)\b`)
	capSSN         = regexp.MustCompile(`\b(ssn|social security)\b`)
	capZip         = regexp.MustCompile(`\b(zip|postal)\b`)
	capMoney       = regexp.MustCompile(`\b(income|amount|cost|fees?|rent|salary|wages?|price|payment|balance|budget|benefits?)\b|\$`)
	capMultiple    = regexp.MustCompile(`multiple`)
	capFirstName   = regexp.MustCompile(`^(first|given)\s*name\b`)
	capLastName    = regexp.MustCompile(`^(last|family|sur)\s*name\b|^surname\b`)
	capNamePart    = regexp.MustCompile(`^(first|given|middle|last|family|sur)\s*name\b|^surname\b|^middle initial\b`)
	capCity        = regexp.MustCompile(`^city\b|\btown\b`)
	capAddrPart    = regexp.MustCompile(`^(street|address|addr)|address line|^apt|^suite|^unit\b|^city\b|\btown\b|^state\b|\bcounty\b|\b(zip|postal)\b`)
)

func isCapPlaceholder(o CapturedOption, i int, control string) bool {
	l := strings.TrimSpace(capDots.ReplaceAllString(strings.TrimSpace(o.Label), ""))
	return capPlaceholder.MatchString(l) || (control == "select" && i == 0 && o.Value == "" && capFirstWords.MatchString(o.Label))
}

func captureType(f CapturedField) (string, string) {
	l := strings.ToLower(f.Label + " " + f.Name)
	switch f.Control {
	case "textarea":
		return "Multi-Line", ""
	case "select":
		if !f.Multiple && capStaff.MatchString(l) {
			return "User List", "A list of staff in the source. In Apricot, a User List picks from the organization's users."
		}
		if f.Multiple {
			return "Multi-Select Dropdown", ""
		}
		return "Dropdown", ""
	case "radio":
		return "Radio Button", ""
	case "checkbox":
		return "Checkbox", ""
	case "file":
		if f.InputType == "file" && capMultiple.MatchString(l) {
			return "Attach Docs - Multiple", ""
		}
		return "Attach Doc", ""
	}
	t := f.InputType
	if t == "" {
		t = "text"
	}
	switch {
	case t == "email" || capEmail.MatchString(l):
		return "Email", ""
	case t == "tel" || capPhone.MatchString(l):
		return "Phone", ""
	case t == "date" || capDate.MatchString(l):
		return "Date", ""
	case t == "time":
		return "Time", ""
	case t == "datetime-local":
		return "Date", "The source has date and time in one field. Add a Time field beside it if the time matters."
	case t == "url" || capURL.MatchString(l):
		return "Website", ""
	case capSSN.MatchString(l):
		return "Social Security Number", ""
	case capZip.MatchString(l):
		return "Zip", ""
	case t == "number" || t == "range":
		if t == "range" {
			between := ""
			if (f.Min != nil && *f.Min != "") || (f.Max != nil && *f.Max != "") {
				lo, hi := "?", "?"
				if f.Min != nil {
					lo = *f.Min
				}
				if f.Max != nil {
					hi = *f.Max
				}
				between = fmt.Sprintf(" (%s to %s)", lo, hi)
			}
			return "Likert Scale", fmt.Sprintf("A slider in the source%s. Apricot has no slider: a Likert Scale or a Numeric field with a minimum and maximum are the closest.", between)
		}
		if capMoney.MatchString(l) {
			return "Currency", ""
		}
		if strings.Contains(f.Step, ".") {
			return "Decimal", ""
		}
		return "Numeric", ""
	}
	return "Text", ""
}

// capField is a spec field being made, with its place on the page.
type capField struct {
	label, typ, source, note, hint string
	required                       bool
	options                        any // []string or "unknown"
	charLimit                      int
	min, max                       *string
	top, left                      *float64
	tail                           []string // keys a merge added, written last
}

func (f *capField) obj() *Obj {
	// The key order of capture.ts: a merged field's new keys come last, as with JS's object spread.
	o := NewObj().Set("label", f.label).Set("type", f.typ).Set("source", f.source)
	tail := map[string]bool{}
	for _, k := range f.tail {
		tail[k] = true
	}
	if f.required && !tail["required"] {
		o.Set("required", true)
	}
	if f.note != "" && !tail["note"] {
		o.Set("note", f.note)
	}
	if f.options != nil {
		o.Set("options", f.options)
	}
	if f.charLimit > 0 {
		o.Set("charLimit", f.charLimit)
	}
	if f.min != nil {
		o.Set("min", *f.min)
	}
	if f.max != nil {
		o.Set("max", *f.max)
	}
	if f.hint != "" {
		o.Set("hint", f.hint)
	}
	for _, k := range f.tail {
		if k == "required" && f.required {
			o.Set("required", true)
		}
		if k == "note" && f.note != "" {
			o.Set("note", f.note)
		}
	}
	return o
}

// FromCapture: one Tier 1 form, sections by heading, rows by position on the page.
func FromCapture(cap Capture, formName string) *Obj {
	order := []string{}
	bySection := map[string][]CapturedField{}
	for _, f := range cap.Fields {
		if f.Label == "" && len(f.Options) == 0 {
			continue
		}
		k := f.Section
		if k == "" {
			k = "Main"
		}
		if _, ok := bySection[k]; !ok {
			order = append(order, k)
		}
		bySection[k] = append(bySection[k], f)
	}
	sections := []any{}
	for _, name := range order {
		fields := []*capField{}
		for _, f := range bySection[name] {
			typ, note := captureType(f)
			unplaced := f.Top == nil || (f.HiddenNow && *f.Top == 0 && (f.Left == nil || *f.Left == 0))
			label := f.Label
			if label == "" {
				label = f.Name
			}
			if label == "" {
				label = "Untitled"
			}
			source := f.Control
			if f.InputType != "" && f.InputType != "text" {
				source += " (" + f.InputType + ")"
			}
			if f.Name != "" {
				source += fmt.Sprintf(" %q", f.Name)
			}
			sf := &capField{label: label, typ: typ, source: source, required: f.Required}
			if !unplaced {
				sf.top, sf.left = f.Top, f.Left
			}
			notes := []string{}
			if note != "" {
				notes = append(notes, note)
			}
			if f.HiddenNow {
				notes = append(notes, "Hidden in the source until another answer shows it. Add a form logic rule in Apricot for this.")
			}
			sf.note = strings.Join(notes, " ")
			if (f.Control == "select" || f.Control == "radio" || f.Control == "checkbox") && typ != "User List" {
				opts := []CapturedOption{}
				for i, o := range f.Options {
					if !isCapPlaceholder(o, i, f.Control) {
						opts = append(opts, o)
					}
				}
				if f.Control == "checkbox" && len(opts) == 1 && (opts[0].Label == "" || opts[0].Label == f.Label) {
					sf.options = []string{"Yes"}
				} else if len(opts) > 0 {
					list := []string{}
					for _, o := range opts {
						if o.Label != "" {
							list = append(list, o.Label)
						} else {
							list = append(list, o.Value)
						}
					}
					sf.options = list
				} else {
					sf.options = "unknown"
				}
			}
			if f.MaxLength > 0 && (typ == "Text" || typ == "Multi-Line") {
				sf.charLimit = f.MaxLength
			}
			if typ == "Numeric" || typ == "Decimal" {
				sf.min, sf.max = f.Min, f.Max
			}
			if f.Placeholder != "" && (typ == "Text" || typ == "Multi-Line" || typ == "Numeric" || typ == "Decimal" || typ == "Currency") {
				sf.hint = f.Placeholder
			}
			fields = append(fields, sf)
		}
		fields = mergeParts(fields)

		// Fields with no position (hidden ones) follow the field before them on the page, on a row of their own.
		type keyed struct {
			f   *capField
			i   int
			key float64
			own bool
		}
		ks := []keyed{}
		prev := 0.0
		for i, f := range fields {
			own := f.top == nil
			key := prev + 0.001
			if !own {
				key = *f.top
			}
			prev = key
			ks = append(ks, keyed{f, i, key, own})
		}
		left := func(f *capField) float64 {
			if f.left == nil {
				return 0
			}
			return *f.left
		}
		sort.SliceStable(ks, func(a, b int) bool {
			if ks[a].key != ks[b].key {
				return ks[a].key < ks[b].key
			}
			if left(ks[a].f) != left(ks[b].f) {
				return left(ks[a].f) < left(ks[b].f)
			}
			return ks[a].i < ks[b].i
		})
		rows := [][]any{}
		rowTop := math.NaN()
		for _, k := range ks {
			top := math.NaN()
			if !k.own {
				top = *k.f.top
			}
			if len(rows) > 0 && !math.IsNaN(top) && math.Abs(top-rowTop) <= 12 && len(rows[len(rows)-1]) < 9 {
				rows[len(rows)-1] = append(rows[len(rows)-1], k.f.obj())
			} else {
				rows = append(rows, []any{k.f.obj()})
				rowTop = top
			}
		}
		rowsAny := make([]any, len(rows))
		for i, r := range rows {
			rowsAny[i] = r
		}
		sections = append(sections, NewObj().Set("name", name).Set("rows", rowsAny))
	}
	if formName == "" {
		formName = cap.Title
	}
	if formName == "" {
		formName = "New form"
	}
	form := NewObj().Set("name", formName).Set("tier", 1).Set("sections", sections)
	return NewObj().Set("forms", []any{form})
}

// mergeParts: first/middle/last name fields become one Name field; street/city/state/zip one Address Lookup.
func mergeParts(fields []*capField) []*capField {
	is := func(f *capField, re *regexp.Regexp) bool { return re.MatchString(strings.ToLower(f.label)) }
	index := func(list []*capField, re *regexp.Regexp) int {
		for i, f := range list {
			if is(f, re) {
				return i
			}
		}
		return -1
	}
	out := fields
	join := func(partRe *regexp.Regexp, label, typ string, noteFor func(labels string) string) {
		parts := []*capField{}
		at := -1
		for i, f := range out {
			if is(f, partRe) {
				parts = append(parts, f)
				if at < 0 {
					at = i
				}
			}
		}
		if at < 0 {
			return
		}
		quoted, sources := []string{}, []string{}
		req := false
		for _, p := range parts {
			quoted = append(quoted, fmt.Sprintf("%q", p.label))
			sources = append(sources, p.source)
			req = req || p.required
		}
		m := *out[at]
		m.tail = append([]string{}, m.tail...)
		if req && !m.required {
			m.tail = append(m.tail, "required")
		}
		if m.note == "" {
			m.tail = append(m.tail, "note")
		}
		m.label, m.typ, m.required = label, typ, req
		m.note = noteFor(strings.Join(quoted, ", "))
		m.source = strings.Join(sources, " + ")
		m.hint, m.charLimit = "", 0
		if typ == "Address Lookup" {
			m.options = nil
		}
		next := []*capField{}
		for i, f := range out {
			if i == at {
				next = append(next, &m)
				continue
			}
			isPart := false
			for _, p := range parts {
				if p == f {
					isPart = true
				}
			}
			if !isPart {
				next = append(next, f)
			}
		}
		out = next
	}
	if index(out, capFirstName) >= 0 && index(out, capLastName) >= 0 {
		join(capNamePart, "Name", "Name", func(l string) string {
			return fmt.Sprintf("One Name field for %s in the source. Apricot's Name field has first, middle and last parts.", l)
		})
	}
	if index(out, capCity) >= 0 && index(out, capZip) >= 0 {
		join(capAddrPart, "Address", "Address Lookup", func(l string) string {
			return fmt.Sprintf("One Address Lookup field for %s in the source.", l)
		})
	}
	return out
}
