package formkit

// Checks a form spec and turns it into the toolkit's form designs, one per form. A port of
// src/formkit/compile.ts: the same rules, paths and messages (TestCompileParity checks they agree).
// Every problem says where it is and how to fix it, so a model can fix its own spec in a loop:
//   error   the spec is wrong: fix it.
//   needs   something only the user can answer (unknown options, which Tier 1 form): ask, then fix.
//   warning the spec was adjusted or something needs a step in Apricot afterwards: tell the user.

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

type Problem struct {
	Level   string `json:"level"`
	Path    string `json:"path"`
	Form    string `json:"form,omitempty"`
	Field   string `json:"field,omitempty"`
	Message string `json:"message"`
	Fix     string `json:"fix,omitempty"`
}

// DField, DSection and Design are the toolkit's form design (layout.ts), as the Forms page saves it.
type DField struct {
	ID        string         `json:"id"`
	GUID      string         `json:"guid"`
	Label     string         `json:"label"`
	Type      int            `json:"type"`
	Required  bool           `json:"required"`
	Duplicate bool           `json:"duplicate"`
	Options   []string       `json:"options,omitempty"`
	Settings  FieldSettings  `json:"settings"`
	Props     map[string]any `json:"props"`
}

type DSection struct {
	ID   string      `json:"id"`
	Name string      `json:"name"`
	Rows [][]*DField `json:"rows"`
}

type Design struct {
	Name      string         `json:"name"`
	ParentID  int            `json:"parentId"`
	Sections  []*DSection    `json:"sections"`
	FormProps map[string]any `json:"formProps,omitempty"`
	Tier2     bool           `json:"tier2,omitempty"`
	Rules     []*DRule       `json:"rules,omitempty"`
}

func (d *Design) Fields() []*DField {
	out := []*DField{}
	for _, s := range d.Sections {
		for _, r := range s.Rows {
			out = append(out, r...)
		}
	}
	return out
}

// FieldMeta: what the design has no place for. Absent and "" differ, as in compile.ts.
type FieldMeta struct {
	Ref            string  `json:"ref"`
	Source         *string `json:"source,omitempty"`
	Note           *string `json:"note,omitempty"`
	ProposedFrom   *string `json:"proposedFrom,omitempty"`
	UnknownOptions *string `json:"unknownOptions,omitempty"`
	LinkToName     *string `json:"linkToName,omitempty"`
}

// ParentRef: a form in this spec (by position), an Apricot form ID, or an Apricot form's name.
type ParentRef struct {
	Form *int    `json:"form,omitempty"`
	ID   *int    `json:"id,omitempty"`
	Name *string `json:"name,omitempty"`
}

type CompiledForm struct {
	Name   string                `json:"name"`
	Tier   int                   `json:"tier"`
	Parent *ParentRef            `json:"parent,omitempty"`
	Design *Design               `json:"design"`
	Meta   map[string]*FieldMeta `json:"meta"`
}

type Compiled struct {
	Forms    []*CompiledForm `json:"forms"`
	Problems []Problem       `json:"problems"`
	Counts   map[string]int  `json:"counts"`
}

// Keys people and models write for the same thing.
var fieldKeys = map[string]string{
	"label": "label", "name": "label", "title": "label", "question": "label", "text": "label",
	"type": "type", "fieldtype": "type", "kind": "type",
	"ref": "ref", "id": "ref", "key": "ref",
	"required": "required", "isrequired": "required", "mandatory": "required",
	"duplicate": "duplicate", "duplicatecheck": "duplicate", "unique": "duplicate",
	"options": "options", "choices": "options", "values": "options", "items": "options",
	"inputs": "inputs", "calcinputs": "inputs", "fields": "inputs",
	"linkto": "linkTo", "link": "linkTo", "form": "linkTo", "targetform": "linkTo",
	"hint": "hint", "placeholder": "hint",
	"tooltip": "tooltip", "help": "tooltip", "helptext": "tooltip", "description": "tooltip",
	"default": "default", "defaultvalue": "default",
	"min": "min", "minimum": "min", "max": "max", "maximum": "max",
	"charlimit": "charLimit", "maxlength": "charLimit", "characterlimit": "charLimit",
	"besideprevious": "besidePrevious", "sameRow": "besidePrevious", "samerow": "besidePrevious",
	"settings": "settings", "properties": "settings", "props": "settings",
	"source": "source", "note": "note", "notes": "note",
}

func fieldKey(k string) string {
	if v, ok := fieldKeys[Loose(k)]; ok {
		return v
	}
	return fieldKeys[k]
}

var commonKeys = map[string]string{
	"searchable": "searchable", "quickview": "quickView", "hidden": "hidden", "readonly": "readOnly", "clearoncopy": "clearOnCopy",
	"restricted": "restricted", "tooltip": "tooltip", "referencetag": "referenceTag", "externalid": "externalId",
}

var (
	placeholderOption = regexp.MustCompile(`(?i)^(…|\.{2,}|etc\.?|and so on|more|other options|tbd|todo|\?+)$`)
	spaces            = regexp.MustCompile(`\s+`)
	numberText        = regexp.MustCompile(`^-?\d+(\.\d+)?$`)
	firstNameRe       = regexp.MustCompile(`^(.*?)\s*(?:first|given)\s*name$`)
	lastNameRe        = regexp.MustCompile(`^(.*?)\s*(?:last|family|sur)\s*name$|^(.*?)\s*surname$`)
	wordStart         = regexp.MustCompile(`\b\w`)
	trailingIndex     = regexp.MustCompile(`\[\d+\]$`)
)

func strp(s string) *string { return &s }
func intp(n int) *int       { return &n }

// Compile checks a spec (as Parse reads it). newGUID makes field GUIDs; nil for random ones.
var placeholderRe = regexp.MustCompile(`(?i)^(?:<.*>|\[.*\]|\{.*\}|\?+|tbd|todo|unknown|n/?a|none|x{3,}|.*\b(?:replace|placeholder|fill in|tbd|tbc|todo|your (?:tier ?1 )?form|parent form|tier ?1 form|form name|the parent)\b.*)$`)
var placeholderSep = regexp.MustCompile(`[_-]+`)

// LooksLikePlaceholder: a name a model wrote instead of asking ("REPLACE_WITH_TIER1_FORM", "<parent form>", "TBD").
func LooksLikePlaceholder(s string) bool {
	return placeholderRe.MatchString(strings.TrimSpace(placeholderSep.ReplaceAllString(s, " ")))
}

func Compile(input any, newGUID func() string) *Compiled {
	if newGUID == nil {
		newGUID = NewGUID
	}
	problems := []Problem{}
	add := func(level, path, message, fix, form, field string) {
		problems = append(problems, Problem{Level: level, Path: path, Message: message, Fix: fix, Form: form, Field: field})
	}
	done := func(forms []*CompiledForm) *Compiled {
		counts := map[string]int{"error": 0, "needs": 0, "warning": 0}
		for _, p := range problems {
			counts[p.Level]++
		}
		return &Compiled{Forms: forms, Problems: problems, Counts: counts}
	}

	// A single form without the "forms" list is fine too.
	var forms []any
	if o, ok := isObj(input); ok {
		if v, _ := o.Get("forms"); v != nil {
			forms, _ = isArr(v)
		}
		if forms == nil {
			if v, _ := o.Get("sections"); v != nil {
				if _, ok := isArr(v); ok {
					forms = []any{o}
				}
			}
		}
	}
	if forms == nil {
		add("error", "", `The spec must be an object with a "forms" list.`, `Write { "forms": [ { "name": …, "sections": [ … ] } ] }.`, "", "")
		return done([]*CompiledForm{})
	}
	if len(forms) == 0 {
		add("error", "forms", "The spec has no forms.", "Add at least one form.", "", "")
	}

	names := make([]string, len(forms))
	for i, f := range forms {
		if o, ok := isObj(f); ok {
			v, _ := o.Get("name")
			names[i] = str(v)
		}
	}
	compiled := []*CompiledForm{}

	for fi, formV := range forms {
		fp := fmt.Sprintf("forms[%d]", fi)
		form, ok := isObj(formV)
		if !ok {
			add("error", fp, "Each form must be an object.", "", "", "")
			continue
		}
		get := func(k string) (any, bool) { return form.Get(k) }
		nameV, _ := get("name")
		name := str(nameV)
		if name == "" {
			add("error", fp+".name", "The form has no name.", "Give it the name people will see in Apricot.", "", "")
		} else {
			n := 0
			for _, x := range names {
				if Loose(x) == Loose(name) {
					n++
				}
			}
			if n > 1 {
				add("error", fp+".name", fmt.Sprintf("Two forms are named %q.", name), "Give each form its own name.", name, "")
			}
		}
		if l := len([]rune(name)); l > 100 {
			add("warning", fp+".name", fmt.Sprintf("The form name is %d characters long.", l), "Use a shorter name.", name, "")
		}

		// Tier and parent.
		tierV, hasTier := get("tier")
		parentV, hasParent := get("parent")
		parentGiven := hasParent && parentV != nil && parentV != ""
		tierIn := math.NaN()
		if hasTier {
			tierIn = jsNumber(tierV)
			if tierIn != 1 && tierIn != 2 {
				add("error", fp+".tier", fmt.Sprintf("Tier must be 1 or 2, not %s.", Marshal(tierV)), "", name, "")
			}
		}
		tier := 1
		if tierIn == 2 || (!hasTier && parentGiven) {
			tier = 2
		}
		var parent *ParentRef
		if tier == 1 && parentGiven {
			add("error", fp+".parent", "A Tier 1 form has no parent.", `Remove "parent", or set "tier": 2.`, name, "")
		}
		if tier == 2 {
			pName := ""
			pID := math.NaN()
			if s, ok := parentV.(string); ok {
				pName = strings.TrimSpace(s)
				if digits.MatchString(strings.TrimSpace(s)) {
					pID = jsNumber(s)
				}
			} else if po, ok := isObj(parentV); ok {
				v, _ := po.Get("name")
				pName = str(v)
				if idv, has := po.Get("id"); has {
					pID = jsNumber(idv)
				}
			} else if isNumber(parentV) {
				pID = jsNumber(parentV)
			}
			if pID == math.Trunc(pID) && pID > 0 && !math.IsInf(pID, 0) {
				parent = &ParentRef{ID: intp(int(pID))}
			} else if pName != "" && LooksLikePlaceholder(pName) {
				add("needs", fp+".parent", fmt.Sprintf("%q looks like a placeholder, not the name of a form.", pName), `Ask the user which Tier 1 form it goes under. Then set "parent" to the form's name (in this spec or in Apricot) or its Apricot form ID.`, name, "")
			} else if pName != "" {
				local := -1
				for i, n := range names {
					if i != fi && Loose(n) == Loose(pName) {
						local = i
						break
					}
				}
				if local >= 0 {
					pf, _ := isObj(forms[local])
					pt, hasPT := pf.Get("tier")
					pp, _ := pf.Get("parent")
					ptn := 1.0
					if hasPT && pt != nil {
						ptn = jsNumber(pt)
					}
					if ptn == 2 || (!hasPT && truthy(pp)) {
						add("error", fp+".parent", fmt.Sprintf("%q is a Tier 2 form. A Tier 2 form goes under a Tier 1 form.", pName), "", name, "")
					}
					parent = &ParentRef{Form: intp(local)}
				} else {
					parent = &ParentRef{Name: strp(pName)}
				}
			} else {
				add("needs", fp+".parent", "This Tier 2 form doesn't say which Tier 1 form it goes under.", `Ask the user. Then set "parent" to the form's name (in this spec or in Apricot) or its Apricot form ID.`, name, "")
			}
		}

		meta := map[string]*FieldMeta{}
		sections := []*DSection{}
		type refEntry struct {
			key    string
			fields []*DField
		}
		refs := map[string][]*DField{}
		later := []func(){}
		paths := map[string]string{}
		fieldN := 0

		var sectionsIn []any
		if v, _ := get("sections"); v != nil {
			sectionsIn, _ = isArr(v)
		}
		if len(sectionsIn) == 0 {
			add("error", fp+".sections", "The form has no sections.", `Add "sections": [ { "name": "Main", "rows": [ … ] } ].`, name, "")
		}

		allFields := func() []*DField {
			out := []*DField{}
			for _, s := range sections {
				for _, r := range s.Rows {
					out = append(out, r...)
				}
			}
			return out
		}

		findRef := func(ref, path, from string) *DField {
			hits := refs[Loose(ref)]
			if len(hits) == 1 {
				return hits[0]
			}
			if len(hits) > 1 {
				add("error", path, fmt.Sprintf("%q: more than one field is called %q.", from, ref), `Give one of them a "ref" and use that.`, name, from)
			} else {
				add("error", path, fmt.Sprintf("%q: no field on this form is called %q.", from, ref), "Use the label or ref of a field on the same form.", name, from)
			}
			return nil
		}

		options := func(list []any, style, path, label string) []string {
			out := []string{}
			numbered := false
			for i, o := range list {
				l, v := "", ""
				if oo, ok := isObj(o); ok {
					lv, _ := oo.Get("label")
					vv, _ := oo.Get("value")
					l, v = str(lv), str(vv)
				} else {
					s := str(o)
					cut := strings.LastIndex(s, "|")
					if style == "paired" && cut > 0 {
						l, v = strings.TrimSpace(s[:cut]), strings.TrimSpace(s[cut+1:])
					} else {
						l = s
					}
				}
				if strings.Contains(l, "|") {
					add("warning", fmt.Sprintf("%s[%d]", path, i), fmt.Sprintf(`%q: an option can't contain "|", so it's replaced with a space.`, label), "", name, label)
					l = strings.TrimSpace(spaces.ReplaceAllString(strings.ReplaceAll(l, "|", " "), " "))
				}
				if l == "" {
					continue
				}
				if placeholderOption.MatchString(l) {
					add("error", fmt.Sprintf("%s[%d]", path, i), fmt.Sprintf("%q: %q isn't an option. It stands for options left out.", label, l), `Write every option, or use "unknown" if you don't know them.`, name, label)
					continue
				}
				if style == "paired" {
					if v == "" {
						v = strconv.Itoa(i + 1)
						numbered = true
					}
					out = append(out, l+"|"+v)
				} else {
					out = append(out, l)
				}
			}
			if numbered {
				add("warning", path, fmt.Sprintf("%q: options without a value are numbered 1, 2, 3… in order. Apricot stores these numbers.", label), `If the scores differ, write "Label|Value".`, name, label)
			}
			if style == "milestones" {
				if len(out) > 10 {
					add("error", path, fmt.Sprintf("%q has %d levels. Milestones/Goals has up to 10.", label, len(out)), "", name, label)
					out = out[:10]
				}
				for len(out) < 10 {
					out = append(out, "")
				}
				return out
			}
			seen := map[string]bool{}
			for _, o := range out {
				head := strings.Split(o, "|")[0]
				key := Loose(head)
				if seen[key] {
					add("warning", path, fmt.Sprintf("%q has the option %q twice.", label, head), "", name, label)
				}
				seen[key] = true
			}
			if len(out) == 0 {
				add("needs", path, fmt.Sprintf("%q has no options.", label), "Ask the user for them.", name, label)
			}
			return out
		}

		setSetting := func(field *DField, defs []PropDef, key string, value any, path, typeLabel string) {
			k := Loose(key)
			if common, ok := commonKeys[k]; ok {
				st := &field.Settings
				switch common {
				case "tooltip":
					st.Tooltip = str(value)
				case "referenceTag":
					st.ReferenceTag = str(value)
				case "externalId":
					st.ExternalID = str(value)
				default:
					b, ok := yes(value)
					if !ok {
						add("error", path, fmt.Sprintf("%q: %s must be true or false.", field.Label, key), "", name, field.Label)
						return
					}
					switch common {
					case "searchable":
						st.Searchable = b
					case "quickView":
						st.QuickView = b
					case "hidden":
						st.Hidden = b
					case "readOnly":
						st.ReadOnly = b
					case "clearOnCopy":
						st.ClearOnCopy = b
					case "restricted":
						st.Restricted = b
					}
				}
				return
			}
			var def *PropDef
			for _, try := range []func(d PropDef) bool{
				func(d PropDef) bool { return d.Property == key },
				func(d PropDef) bool { return Loose(d.Property) == k },
				func(d PropDef) bool { return Loose(d.Label) == k },
				func(d PropDef) bool { return strings.HasPrefix(Loose(d.Label), k) && len(k) >= 4 },
			} {
				for i := range defs {
					if try(defs[i]) {
						def = &defs[i]
						break
					}
				}
				if def != nil {
					break
				}
			}
			if def == nil {
				known := []string{}
				for _, d := range defs {
					if !OrgSettings[d.Property] && d.Kind != "hidden" && d.Kind != "field" && d.Property != "restricted_description" {
						known = append(known, d.Property)
					}
				}
				known = append(known, "searchable", "quickView", "hidden", "readOnly", "clearOnCopy", "restricted", "tooltip")
				add("error", path, fmt.Sprintf("A %s field has no setting %q.", typeLabel, key), fmt.Sprintf("Its settings: %s.", strings.Join(known, ", ")), name, field.Label)
				return
			}
			if OrgSettings[def.Property] || def.Kind == "hidden" || def.Kind == "field" {
				fix := "It depends on the organization: set it in Apricot after creating the form."
				if def.Property == "link_to" {
					fix = `Use "linkTo".`
				} else if def.Kind == "field" {
					fix = `Use "inputs".`
				}
				add("error", path, fmt.Sprintf("%q: %q is set another way.", field.Label, def.Property), fix, name, field.Label)
				return
			}
			switch def.Kind {
			case "checkbox":
				b, ok := yes(value)
				if !ok {
					add("error", path, fmt.Sprintf("%q: %s must be true or false.", field.Label, def.Label), "", name, field.Label)
					return
				}
				field.Props[def.Property] = map[bool]int{true: 1, false: 0}[b]
			case "select", "radio":
				v := str(value)
				var c *Choice
				for i := range def.Choices {
					if def.Choices[i].Value == v {
						c = &def.Choices[i]
						break
					}
				}
				if c == nil {
					for i := range def.Choices {
						if Loose(def.Choices[i].Label) == Loose(v) || Loose(def.Choices[i].Value) == Loose(v) {
							c = &def.Choices[i]
							break
						}
					}
				}
				if c == nil {
					list := []string{}
					for _, ch := range def.Choices {
						list = append(list, fmt.Sprintf("%q (%s)", ch.Value, ch.Label))
					}
					add("error", path, fmt.Sprintf("%q: %s can't be %s.", field.Label, def.Label, Marshal(value)), fmt.Sprintf("Use one of: %s.", strings.Join(list, ", ")), name, field.Label)
					return
				}
				field.Props[def.Property] = c.Value
			case "number":
				if str(value) != "" && !numberText.MatchString(str(value)) {
					add("error", path, fmt.Sprintf("%q: %s must be a number.", field.Label, def.Label), "", name, field.Label)
					return
				}
				field.Props[def.Property] = str(value)
			default:
				field.Props[def.Property] = str(value)
			}
		}

		autoPopulate := func(field *DField, path string) {
			links := []*DField{}
			for _, x := range allFields() {
				if x.Type == 38 {
					links = append(links, x)
				}
			}
			if len(links) == 1 {
				field.Props["linking_field_guid"] = links[0].GUID
			}
			if len(links) == 0 {
				add("error", path, fmt.Sprintf("%q is an Auto Populate field, which copies through a Link on the same form. This form has no Link.", field.Label), "Add a Link field, or use another type.", name, field.Label)
			}
			add("warning", path, fmt.Sprintf("%q (Auto Populate): pick the field it copies in Apricot after creating the form.", field.Label), "", name, field.Label)
		}

		makeField := func(raw any, path string) *DField {
			rawObj, ok := isObj(raw)
			if !ok {
				add("error", path, "Each field must be an object with a label and a type.", "", name, "")
				return nil
			}
			// Known keys, whatever way they're written.
			f := map[string]any{}
			has := func(k string) bool { _, ok := f[k]; return ok }
			rawLabel, _ := rawObj.Get("label")
			for _, k := range rawObj.Keys {
				v := rawObj.Vals[k]
				if key := fieldKey(k); key != "" {
					if !has(key) {
						f[key] = v
					}
				} else {
					add("warning", path+"."+k, fmt.Sprintf("%q isn't a field key, so it's ignored.", k), `Put type settings in "settings". Field keys: label, type, required, duplicate, options, ref, inputs, linkTo, hint, tooltip, default, min, max, charLimit, settings, source, note.`, name, str(rawLabel))
				}
			}
			label := str(f["label"])
			if label == "" {
				add("error", path+".label", "A field has no label.", "Give it the label people will see.", name, "")
				return nil
			}
			tv := f["type"]
			if s, ok := tv.(string); ok && digits.MatchString(strings.TrimSpace(s)) {
				n, _ := strconv.Atoi(strings.TrimSpace(s))
				tv = n
			}
			t := FindType(tv)
			if t == nil {
				near := []string{}
				if s, ok := f["type"].(string); ok {
					near = NearTypes(s, 3)
				}
				what := "no type"
				if has("type") {
					what = fmt.Sprintf("the type %s isn't an Apricot field type", Marshal(f["type"]))
				}
				fix := "Run the types command for the full list."
				if len(near) > 0 {
					q := make([]string, len(near))
					for i, n := range near {
						q[i] = fmt.Sprintf("%q", n)
					}
					fix = fmt.Sprintf("Did you mean %s? Run the types command for the full list.", strings.Join(q, ", "))
				}
				add("error", path+".type", fmt.Sprintf("%q: %s.", label, what), fix, name, label)
				return nil
			}
			typ := t.ID
			fieldN++
			id := fmt.Sprintf("f%d_%d", fi+1, fieldN)
			holds := HoldsValue(typ)
			field := &DField{ID: id, GUID: newGUID(), Label: label, Type: typ, Settings: defaultSettings(typ), Props: noRequiredParts(typ)}
			m := &FieldMeta{Ref: str(f["ref"])}
			if m.Ref == "" {
				m.Ref = label
			}
			if has("source") {
				m.Source = strp(str(f["source"]))
			}
			if has("note") {
				m.Note = strp(str(f["note"]))
			}
			meta[id] = m
			for _, key := range []string{Loose(m.Ref), Loose(label)} {
				dup := false
				for _, x := range refs[key] {
					if x == field {
						dup = true
					}
				}
				if !dup {
					refs[key] = append(refs[key], field)
				}
			}

			req, reqOK := false, true
			if has("required") {
				req, reqOK = yes(f["required"])
			}
			if !reqOK {
				add("error", path+".required", fmt.Sprintf("%q: required must be true or false.", label), "", name, label)
			} else if req && !holds {
				add("warning", path+".required", fmt.Sprintf("%q is a %s field, which holds no value, so it can't be required.", label, t.Label), "", name, label)
			} else {
				field.Required = req
			}
			// A required Address Lookup has its main parts required, as in the Forms page (CreateForm.tsx).
			if field.Required {
				for k := range field.Props {
					if strings.HasPrefix(k, "require_") {
						delete(field.Props, k)
					}
				}
			}

			dup, dupOK := false, true
			if has("duplicate") {
				dup, dupOK = yes(f["duplicate"])
			}
			if !dupOK {
				add("error", path+".duplicate", fmt.Sprintf("%q: duplicate must be true or false.", label), "", name, label)
			} else if dup && !canDuplicate(typ, tier == 2) {
				where := ""
				if holds {
					where = " on a Tier 2 form"
				}
				add("warning", path+".duplicate", fmt.Sprintf("Apricot doesn't allow a duplicate check on a %s field%s. %q isn't part of it.", t.Label, where, label), "", name, label)
			} else {
				field.Duplicate = dup
			}

			// Options.
			if style := OptionStyle(typ); style != "" {
				o := f["options"]
				arr, isList := isArr(o)
				oo, isO := isObj(o)
				unknownFlag := false
				if isO {
					u, _ := oo.Get("unknown")
					unknownFlag = truthy(u)
				}
				var proposed []any
				if isO {
					if p, _ := oo.Get("proposed"); p != nil {
						proposed, _ = isArr(p)
					}
				}
				switch {
				case o == nil || (isList && len(arr) == 0):
					if style != "milestones" {
						m.UnknownOptions = strp("")
						add("needs", path+".options", fmt.Sprintf("%q has no options.", label), `Ask the user for them, or set "options": "unknown" until you know.`, name, label)
					}
				case o == "unknown" || (isO && unknownFlag):
					note := ""
					if isO {
						nv, _ := oo.Get("note")
						note = str(nv)
					}
					m.UnknownOptions = strp(note)
					extra := ""
					if note != "" {
						extra = " " + note
					}
					add("needs", path+".options", fmt.Sprintf("The options of %q aren't known.%s", label, extra), "Ask the user for them. Then write them as a list.", name, label)
				case isO && proposed != nil:
					fv, _ := oo.Get("from")
					m.ProposedFrom = strp(str(fv))
					field.Options = options(proposed, style, path+".options.proposed", label)
					from := ""
					if *m.ProposedFrom != "" {
						from = " (" + *m.ProposedFrom + ")"
					}
					add("needs", path+".options", fmt.Sprintf("The options of %q are proposed%s, not taken from the source.", label, from), "Ask the user to confirm them. Then write them as a plain list.", name, label)
				case isList:
					field.Options = options(arr, style, path+".options", label)
				default:
					add("error", path+".options", fmt.Sprintf(`%q: options must be a list, "unknown", or { "proposed": [ … ] }.`, label), "", name, label)
				}
			} else if has("options") {
				if arr, isList := isArr(f["options"]); !(isList && len(arr) == 0) {
					add("warning", path+".options", fmt.Sprintf("%q is a %s field, which has no options, so they're left out.", label, t.Label), "Use a Dropdown, Radio Button or Checkbox for a list of options.", name, label)
				}
			}

			// Settings: the shortcuts, then "settings".
			defs := TypeSettings(typ)
			type want struct {
				key   string
				value any
				path  string
			}
			wants := []want{}
			shortcut := func(key string, props []string, fallbackCommon string) {
				if !has(key) {
					return
				}
				for _, p := range props {
					for _, d := range defs {
						if d.Property == p {
							wants = append(wants, want{p, f[key], path + "." + key})
							return
						}
					}
				}
				if fallbackCommon != "" {
					wants = append(wants, want{fallbackCommon, f[key], path + "." + key})
				} else {
					add("warning", path+"."+key, fmt.Sprintf("A %s field has no %q setting, so it's left out.", t.Label, key), "", name, label)
				}
			}
			shortcut("hint", []string{"hint"}, "tooltip")
			shortcut("tooltip", nil, "tooltip")
			shortcut("default", []string{"default_value"}, "")
			shortcut("min", []string{"minimum_value"}, "")
			shortcut("max", []string{"maximum_value"}, "")
			shortcut("charLimit", []string{"char_limit"}, "")
			if has("settings") {
				if so, ok := isObj(f["settings"]); !ok {
					add("error", path+".settings", fmt.Sprintf("%q: settings must be an object.", label), "", name, label)
				} else {
					for _, k := range so.Keys {
						wants = append(wants, want{k, so.Vals[k], path + ".settings." + k})
					}
				}
			}
			for _, w := range wants {
				setSetting(field, defs, w.key, w.value, w.path, t.Label)
			}

			// Calculations: their inputs point at fields by GUID once every field is made.
			if calc, ok := CalcInputs[typ]; ok {
				inArr, isList := isArr(f["inputs"])
				ins := []string{}
				for _, x := range inArr {
					ins = append(ins, str(x))
				}
				if !isList {
					slots := make([]string, len(calc.Slots))
					for i, s := range calc.Slots {
						slots[i] = fmt.Sprintf(`"<%s field>"`, s.Ref)
					}
					add("error", path+".inputs", fmt.Sprintf(`%q is a calculation, so it needs "inputs": the fields it reads.`, label), fmt.Sprintf(`Write "inputs": [%s].`, strings.Join(slots, ", ")), name, label)
				} else if len(ins) < len(calc.Slots) || (!calc.More && len(ins) > len(calc.Slots)) {
					labels := make([]string, len(calc.Slots))
					for i, s := range calc.Slots {
						labels[i] = s.Label
					}
					reads := ""
					if calc.More {
						reads = fmt.Sprintf("%d or more fields", len(calc.Slots))
					} else if len(calc.Slots) > 1 {
						reads = fmt.Sprintf("%d fields", len(calc.Slots))
					} else {
						reads = "1 field"
					}
					add("error", path+".inputs", fmt.Sprintf("%q reads %s (%s), not %d.", label, reads, strings.Join(labels, ", "), len(ins)), "", name, label)
				} else {
					later = append(later, func() {
						for i, ref := range ins {
							slot := CalcSlot{Key: fmt.Sprintf("calc_field_%d", i), Ref: calc.Slots[0].Ref, Label: fmt.Sprintf("Field %d", i+1)}
							if i < len(calc.Slots) {
								slot = calc.Slots[i]
							}
							ip := fmt.Sprintf("%s.inputs[%d]", path, i)
							target := findRef(ref, ip, label)
							if target == nil {
								continue
							}
							if target == field {
								add("error", ip, fmt.Sprintf("%q can't read itself.", label), "", name, label)
								continue
							}
							if !refTypeOK(slot.Ref, target.Type) {
								add("error", ip, fmt.Sprintf("%q: %s must be a %s field. %q is a %s field.", label, slot.Label, slot.Ref, target.Label, TypeName(target.Type)), "", name, label)
								continue
							}
							field.Props[slot.Key] = target.GUID
						}
					})
				}
			} else if has("inputs") {
				add("warning", path+".inputs", fmt.Sprintf(`%q isn't a calculation, so "inputs" is left out.`, label), "", name, label)
			}

			// Link and Dynamic fields: the form they use.
			if typ == 38 || typ == 49 || typ == 50 {
				to := f["linkTo"]
				if !has("linkTo") || str(to) == "" {
					what := "reads from"
					if typ == 38 {
						what = "links to"
					}
					add("needs", path+".linkTo", fmt.Sprintf("%q doesn't say which form it %s.", label, what), `Ask the user. Then set "linkTo" to the form's name or Apricot form ID.`, name, label)
				} else if digits.MatchString(str(to)) {
					field.Props["link_to"] = str(to)
				} else if LooksLikePlaceholder(str(to)) {
					add("needs", path+".linkTo", fmt.Sprintf("%q: %q looks like a placeholder, not the name of a form.", label, str(to)), `Ask the user. Then set "linkTo" to the form's name or Apricot form ID.`, name, label)
				} else {
					m.LinkToName = strp(str(to))
				}
			} else if has("linkTo") {
				add("warning", path+".linkTo", fmt.Sprintf(`%q isn't a Link, so "linkTo" is left out.`, label), "", name, label)
			}
			if typ == 64 {
				later = append(later, func() { autoPopulate(field, path) })
			}

			if t.Setup != "" {
				add("warning", path, fmt.Sprintf("%q (%s): %s", label, t.Label, t.Setup), "", name, label)
			}
			paths[id] = path
			return field
		}

		for si, secV := range sectionsIn {
			sp := fmt.Sprintf("%s.sections[%d]", fp, si)
			sec, ok := isObj(secV)
			if !ok {
				add("error", sp, "Each section must be an object.", "", name, "")
				continue
			}
			nv, _ := sec.Get("name")
			secName := str(nv)
			if secName == "" {
				if si == 0 {
					secName = "Main"
				} else {
					secName = fmt.Sprintf("Section %d", si+1)
				}
				add("warning", sp+".name", fmt.Sprintf("A section has no name. It's called %q.", secName), "", name, "")
			}
			// Rows as given, or a fields list with each field on its own row.
			type cell struct {
				f    any
				path string
			}
			rowsIn := [][]cell{}
			rowsV, _ := sec.Get("rows")
			rowsArr, rowsIsList := isArr(rowsV)
			fieldsV, _ := sec.Get("fields")
			fieldsArr, fieldsIsList := isArr(fieldsV)
			if rowsIsList {
				for ri, r := range rowsArr {
					if ra, ok := isArr(r); ok {
						row := []cell{}
						for ci, x := range ra {
							row = append(row, cell{x, fmt.Sprintf("%s.rows[%d][%d]", sp, ri, ci)})
						}
						rowsIn = append(rowsIn, row)
					} else if _, ok := isObj(r); ok {
						rowsIn = append(rowsIn, []cell{{r, fmt.Sprintf("%s.rows[%d]", sp, ri)}})
					} else {
						add("error", fmt.Sprintf("%s.rows[%d]", sp, ri), "Each row must be a list of fields.", "", name, "")
					}
				}
			}
			if fieldsIsList {
				for i, x := range fieldsArr {
					path := fmt.Sprintf("%s.fields[%d]", sp, i)
					beside := false
					if xo, ok := isObj(x); ok {
						for _, k := range xo.Keys {
							if fieldKeys[Loose(k)] == "besidePrevious" {
								if b, ok := yes(xo.Vals[k]); ok && b {
									beside = true
								}
							}
						}
					}
					if beside && len(rowsIn) > 0 {
						rowsIn[len(rowsIn)-1] = append(rowsIn[len(rowsIn)-1], cell{x, path})
					} else {
						rowsIn = append(rowsIn, []cell{{x, path}})
					}
				}
			}
			if !rowsIsList && !fieldsIsList {
				add("error", sp, fmt.Sprintf("Section %q has no rows.", secName), `Add "rows": [ [ field, field ], [ field ] ].`, name, "")
			}

			rows := [][]*DField{}
			for _, row := range rowsIn {
				out := []*DField{}
				for _, c := range row {
					if field := makeField(c.f, c.path); field != nil {
						out = append(out, field)
					}
				}
				// A row holds up to 9 fields: the rest go on the next rows.
				for i := 0; i < len(out); i += MaxColumns {
					rows = append(rows, out[i:min(i+MaxColumns, len(out))])
				}
				if len(out) > MaxColumns {
					add("warning", trailingIndex.ReplaceAllString(row[0].path, ""), fmt.Sprintf("A row had %d fields. Apricot shows up to %d side by side, so it's split into %d rows.", len(out), MaxColumns, (len(out)+MaxColumns-1)/MaxColumns), "", name, "")
				}
			}
			if len(rows) == 0 && (rowsIsList || fieldsIsList) {
				add("warning", sp, fmt.Sprintf("Section %q has no fields, so it's left out.", secName), "", name, "")
			} else if len(rows) > 0 {
				sections = append(sections, &DSection{ID: fmt.Sprintf("s%d", si+1), Name: secName, Rows: rows})
			}
		}

		for _, fn := range later {
			fn()
		}

		// Form settings.
		formProps := map[string]any{}
		if v, has := get("description"); has {
			formProps["description"] = str(v)
		}
		if sv, has := get("settings"); has {
			so, ok := isObj(sv)
			if !ok {
				add("error", fp+".settings", "Form settings must be an object.", "", name, "")
			} else {
				for _, k := range so.Keys {
					v := so.Vals[k]
					p := fp + ".settings." + k
					if Loose(k) == "description" {
						formProps["description"] = str(v)
						continue
					}
					var def *FormSettingDef
					for i := range FormSettings {
						d := &FormSettings[i]
						if d.Key == k || Loose(d.Key) == Loose(k) || Loose(d.Label) == Loose(k) {
							def = d
							break
						}
					}
					if def == nil {
						list := []string{}
						for _, d := range FormSettings {
							list = append(list, fmt.Sprintf("%s (%s)", d.Key, d.Label))
						}
						add("error", p, fmt.Sprintf("%q isn't a form setting.", k), fmt.Sprintf("Form settings: description, %s.", strings.Join(list, ", ")), name, "")
						continue
					}
					if def.Tier2 && tier != 2 {
						add("warning", p, fmt.Sprintf("%s is a Tier 2 setting, so it's left out of this Tier 1 form.", def.Label), "", name, "")
						continue
					}
					switch def.Kind {
					case "flag":
						b, ok := yes(v)
						if !ok {
							add("error", p, fmt.Sprintf("%s must be true or false.", def.Label), "", name, "")
						} else if b {
							formProps[def.Key] = 1
						} else {
							formProps[def.Key] = 0
						}
					case "number":
						n := jsNumber(v)
						if n != math.Trunc(n) || n < 0 || math.IsInf(n, 0) {
							add("error", p, fmt.Sprintf("%s must be a whole number, 0 or more.", def.Label), "", name, "")
						} else {
							formProps[def.Key] = int(n)
						}
					default:
						var c *Choice
						for i := range def.Choices {
							if def.Choices[i].Value == str(v) || Loose(def.Choices[i].Label) == Loose(str(v)) {
								c = &def.Choices[i]
								break
							}
						}
						if c == nil {
							list := []string{}
							for _, ch := range def.Choices {
								list = append(list, fmt.Sprintf("%q (%s)", ch.Value, ch.Label))
							}
							add("error", p, fmt.Sprintf("%s can't be %s.", def.Label, Marshal(v)), fmt.Sprintf("Use one of: %s.", strings.Join(list, ", ")), name, "")
						} else {
							formProps[def.Key] = c.Value
						}
					}
				}
			}
		}
		if rv, has := get("recordName"); has && str(rv) != "" {
			r := str(rv)
			sys, isSys := map[string]string{"recordid": "", "creationdate": "system:creation_date", "modificationdate": "system:modification_date"}[Loose(r)]
			if isSys {
				if sys != "" {
					formProps["record_name_field_guid"] = sys
				}
			} else if target := findRef(r, fp+".recordName", "recordName"); target != nil {
				if !RecordNameTypes[target.Type] {
					add("error", fp+".recordName", fmt.Sprintf("%q can't be the record name: Apricot doesn't offer a %s field for it.", target.Label, TypeName(target.Type)), "", name, "")
				} else if !target.Required {
					add("error", fp+".recordName", fmt.Sprintf("%q can be the record name only if it's required.", target.Label), fmt.Sprintf(`Set "required": true on %q, or pick another field.`, target.Label), name, "")
				} else {
					formProps["record_name_field_guid"] = target.GUID
				}
			}
		}
		// Form logic rules.
		rules := []*DRule{}
		if rv, has := get("rules"); has && rv != nil {
			list, isList := isArr(rv)
			if !isList {
				add("error", fp+".rules", "Rules must be a list.", `Write "rules": [ { "when": [ … ], "then": [ … ] } ].`, name, "")
			} else {
				rc := ruleCompiler{
					add: add, form: name, refs: refs, meta: meta,
					sections: func() []*DSection { return sections },
				}
				rulePaths := []string{}
				for ri, r := range list {
					rp := fmt.Sprintf("%s.rules[%d]", fp, ri)
					if rule := rc.rule(r, rp, ri); rule != nil {
						rules = append(rules, rule)
						rulePaths = append(rulePaths, rp)
					}
				}
				nameRules(rules, rulePaths, sections, func(path, msg string) { add("error", path, msg, "Give each rule its own name.", name, "") })
			}
		}

		anyDup := false
		for _, x := range allFields() {
			if x.Duplicate {
				anyDup = true
			}
		}
		if tier == 2 && (formProps["can_copy"] == 1 || formProps["is_bulk"] == 1) && anyDup {
			add("warning", fp, "A Tier 2 form that allows copies or batch records has no duplicate check, so Apricot turns it off.", "", name, "")
			for _, x := range allFields() {
				x.Duplicate = false
			}
			anyDup = false
		}

		all := allFields()
		// A person's first and last name as separate text fields: Apricot has one Name field for that.
		part := func(f *DField, re *regexp.Regexp) (string, bool) {
			if f.Type == 5 {
				return "", false
			}
			m := re.FindStringSubmatch(strings.ToLower(strings.TrimSpace(f.Label)))
			if m == nil {
				return "", false
			}
			for _, g := range m[1:] {
				if g != "" {
					return strings.TrimSpace(g), true
				}
			}
			return "", true
		}
		for _, first := range all {
			who, ok := part(first, firstNameRe)
			if !ok {
				continue
			}
			var last *DField
			for _, x := range all {
				if w, ok := part(x, lastNameRe); ok && w == who {
					last = x
					break
				}
			}
			if last == nil {
				continue
			}
			nm := "Name"
			if who != "" {
				nm = wordStart.ReplaceAllStringFunc(who, strings.ToUpper) + " Name"
			}
			path := paths[first.ID]
			if path == "" {
				path = fp
			}
			add("error", path, fmt.Sprintf("%q and %q are separate fields. Apricot keeps a person's name in one Name field, with first, middle and last parts.", first.Label, last.Label), fmt.Sprintf(`Replace them (and any middle name field) with one field: { "label": %q, "type": "Name" }, required if either was. Note the change in "note".`, nm), name, first.Label)
		}

		// Apricot's publish checklist: what the Form Designer needs before it publishes the form.
		items, changes := PublishChecklist(sections, tier == 2)
		for _, it := range items {
			at := fp + "." + it.Key
			if it.Field != nil {
				p := paths[it.Field.ID]
				if p == "" {
					p = fp
				}
				at = p + "." + it.Key
			} else if it.Section != nil {
				n, _ := strconv.Atoi(strings.TrimPrefix(it.Section.ID, "s"))
				at = fmt.Sprintf("%s.sections[%d].name", fp, n-1)
			}
			label := ""
			if it.Field != nil {
				label = it.Field.Label
			}
			add(it.Level, at, it.Message, it.Fix, name, label)
		}
		for _, c := range changes {
			p := paths[c.Field.ID]
			if p == "" {
				p = fp
			}
			add("warning", p, c.Message, "", name, c.Field.Label)
		}

		design := &Design{Name: name, Sections: sections, Tier2: tier == 2}
		if parent != nil && parent.ID != nil {
			design.ParentID = *parent.ID
		}
		if len(formProps) > 0 {
			design.FormProps = formProps
		}
		if len(rules) > 0 {
			design.Rules = rules
		}
		compiled = append(compiled, &CompiledForm{Name: name, Tier: tier, Parent: parent, Design: design, Meta: meta})
	}

	// A Tier 2 form under a form in this spec is created after it.
	for i, c := range compiled {
		if c.Parent != nil && c.Parent.Form != nil && *c.Parent.Form == i {
			add("error", fmt.Sprintf("forms[%d].parent", i), fmt.Sprintf("%q can't be its own parent.", c.Name), "", c.Name, "")
		}
	}
	return done(compiled)
}

// CreationOrder: the forms in the order the script creates them, every Tier 1 form before the Tier 2
// forms under it.
func CreationOrder(forms []*CompiledForm) []int {
	first, rest := []int{}, []int{}
	for i, f := range forms {
		if f.Parent != nil && f.Parent.Form != nil {
			rest = append(rest, i)
		} else {
			first = append(first, i)
		}
	}
	return append(first, rest...)
}

// MarshalJSON keeps an empty options list ("options": []) apart from none, as the page's JSON does.
func (f DField) MarshalJSON() ([]byte, error) {
	type plain DField
	out := struct {
		plain
		Options *[]string `json:"options,omitempty"`
	}{plain: plain(f)}
	if f.Options != nil {
		out.Options = &f.Options
	}
	return marshal(out)
}
