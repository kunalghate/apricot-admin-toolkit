package formkit

import (
	"fmt"
	"strings"
)

// ChecklistItem is a part of Apricot's publish checklist that a form fails and that needs a person to decide.
// Port of publishChecklist in src/web/pages/alpha/layout.ts.
type ChecklistItem struct {
	Level   string // "error" or "needs"
	Message string // for people
	Fix     string // for Claude
	Field   *DField
	Section *DSection
	Key     string // label, name, options, duplicate, required
}

// ChecklistChange is a setting the checklist turned on by itself.
type ChecklistChange struct {
	Field   *DField
	Message string
}

// designerName is how the Form Designer compares names (common.js getDuplicates: MooTools clean() and lower case).
func designerName(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }

// PublishChecklist checks Apricot's publish checklist (the Form Designer's validation.js). The designer's
// Publish button refuses a form that fails it; Apricot's server doesn't check, so a form published directly
// could fail it and then can't be published again from the designer. Quick View and Searchable are turned
// on in place when a field fits; the rest is returned for a person.
func PublishChecklist(sections []*DSection, tier2 bool) ([]ChecklistItem, []ChecklistChange) {
	items := []ChecklistItem{}
	changes := []ChecklistChange{}
	fields := []*DField{}
	sectionOf := map[*DField]*DSection{}
	for _, s := range sections {
		for _, r := range s.Rows {
			for _, f := range r {
				fields = append(fields, f)
				sectionOf[f] = s
			}
		}
	}
	if len(fields) == 0 {
		return items, changes
	}

	// Every field label differs, apart from Labels (types 27 and 28).
	labels := map[string]bool{}
	for _, f := range fields {
		if f.Type == 27 || f.Type == 28 {
			continue
		}
		k := designerName(f.Label)
		if labels[k] {
			l := strings.TrimSpace(f.Label)
			items = append(items, ChecklistItem{Level: "error", Key: "label", Field: f, Message: fmt.Sprintf("Two fields are labeled %s. Apricot needs each label on a form to be different.", jsq(l)), Fix: fmt.Sprintf("Give one of them its own label, for example %s.", jsq(l+" ("+sectionOf[f].Name+")"))})
		}
		labels[k] = true
	}
	// Every section name differs.
	names := map[string]bool{}
	for _, s := range sections {
		k := designerName(s.Name)
		if names[k] {
			items = append(items, ChecklistItem{Level: "error", Key: "name", Section: s, Message: fmt.Sprintf("Two sections are called %s. Apricot needs each section name on a form to be different.", jsq(strings.TrimSpace(s.Name))), Fix: "Give one of them its own name."})
		}
		names[k] = true
	}
	// A masked field's options have different values.
	for _, f := range fields {
		if f.Type < 76 || f.Type > 79 {
			continue
		}
		values := map[string]bool{}
		for _, o := range f.Options {
			cut := strings.LastIndex(o, "|")
			if cut < 0 {
				continue
			}
			raw := strings.TrimSpace(o[cut+1:])
			v := designerName(raw)
			if v == "" {
				continue
			}
			if values[v] {
				items = append(items, ChecklistItem{Level: "error", Key: "options", Field: f, Message: fmt.Sprintf("%s has the value %s on more than one option. Apricot needs each value of a masked field to be different.", jsq(f.Label), jsq(raw)), Fix: `Give each option its own value, as "Label|Value".`})
				break
			}
			values[v] = true
		}
	}
	// Tier 1: from 1 to 10 fields in the duplicate check.
	dupes := 0
	for _, f := range fields {
		if f.Duplicate {
			dupes++
		}
	}
	if !tier2 && dupes > 10 {
		items = append(items, ChecklistItem{Level: "error", Key: "duplicate", Message: fmt.Sprintf("%d fields are in the duplicate check. Apricot allows up to 10 on a form.", dupes), Fix: `Keep "duplicate": true only on the fields that identify a record.`})
	}
	if !tier2 && dupes == 0 {
		items = append(items, ChecklistItem{Level: "needs", Key: "duplicate", Message: "No field is in the duplicate check. Apricot publishes a Tier 1 form only when at least one is.", Fix: `Ask the user which fields identify a record (for example Name and Date of Birth). Then set "duplicate": true on them.`})
	}

	// A required field in Quick View. The designer counts any active field in a section that isn't hidden.
	values := []*DField{}
	for _, f := range fields {
		if HoldsValue(f.Type) {
			values = append(values, f)
		}
	}
	var quick *DField
	for _, f := range values {
		if f.Required && f.Settings.QuickView {
			quick = f
			break
		}
	}
	if quick == nil {
		req, shown := []*DField{}, []*DField{}
		for _, f := range values {
			if f.Required {
				req = append(req, f)
				if !f.Settings.Hidden {
					shown = append(shown, f)
				}
			}
		}
		find := func(ok func(*DField) bool) *DField {
			for _, f := range shown {
				if ok(f) {
					return f
				}
			}
			return nil
		}
		quick = find(func(f *DField) bool { return f.Duplicate && f.Type == 5 })
		if quick == nil {
			quick = find(func(f *DField) bool { return f.Duplicate })
		}
		if quick == nil {
			quick = find(func(f *DField) bool { return f.Type == 5 })
		}
		if quick == nil && len(shown) > 0 {
			quick = shown[0]
		}
		if quick == nil && len(req) > 0 {
			quick = req[0]
		}
		if quick != nil {
			quick.Settings.QuickView = true
			changes = append(changes, ChecklistChange{Field: quick, Message: fmt.Sprintf("%s is in Quick View, because Apricot publishes a form only when a required field is in Quick View.", jsq(quick.Label))})
		} else {
			items = append(items, ChecklistItem{Level: "needs", Key: "required", Message: "No field is required. Apricot publishes a form only when a required field is in Quick View.", Fix: `Ask the user which field must be filled in on every record (usually the name). Then set "required": true on it.`})
		}
	}
	// Tier 1: a searchable field.
	if !tier2 && len(values) > 0 {
		any := false
		for _, f := range values {
			if f.Settings.Searchable {
				any = true
			}
		}
		if !any {
			f := quick
			if f == nil {
				f = values[0]
			}
			f.Settings.Searchable = true
			changes = append(changes, ChecklistChange{Field: f, Message: fmt.Sprintf("%s is searchable, because Apricot needs a searchable field on a Tier 1 form.", jsq(f.Label))})
		}
	}
	return items, changes
}

// jsq quotes text the way the TypeScript messages do ("${x}"), without escaping.
func jsq(s string) string { return `"` + s + `"` }
