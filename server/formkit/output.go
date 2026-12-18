package formkit

// What the program makes from a checked spec: the outline and problems for the chat (outline.ts), the
// toolkit's design file (designfile.ts) and the Apricot script (script.ts). Ports of the TypeScript, which
// the editor page uses; the parity tests check they agree.

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
)

// ── Outline and problems ────────────────────────────────────────────────────

var bareValue = regexp.MustCompile(`^\|\d+$`)

func Outline(c *Compiled) string {
	lines := []string{}
	for _, i := range CreationOrder(c.Forms) {
		f := c.Forms[i]
		fields := f.Design.Fields()
		parent := ""
		if p := f.Parent; p != nil {
			switch {
			case p.Form != nil:
				parent = "?"
				if *p.Form < len(c.Forms) {
					parent = c.Forms[*p.Form].Name
				}
			case p.ID != nil:
				parent = fmt.Sprintf("Apricot form %d", *p.ID)
			case p.Name != nil:
				parent = fmt.Sprintf("%q in Apricot", *p.Name)
			}
		}
		tier := "Tier 1"
		if f.Tier == 2 {
			if parent == "" {
				parent = "?"
			}
			tier = "Tier 2 under " + parent
		}
		lines = append(lines, fmt.Sprintf("%s  (%s, %d field%s)", f.Name, tier, len(fields), plural(len(fields))))
		for _, s := range f.Design.Sections {
			lines = append(lines, "  "+s.Name)
			for ri, r := range s.Rows {
				cells := []string{}
				for _, d := range r {
					m := f.Meta[d.ID]
					if m == nil {
						m = &FieldMeta{Ref: d.Label}
					}
					opts := ""
					if style := OptionStyle(d.Type); style != "" {
						if m.UnknownOptions != nil {
							opts = ": OPTIONS UNKNOWN"
						} else {
							o := []string{}
							for _, x := range d.Options {
								if x == "" || bareValue.MatchString(x) {
									continue
								}
								if style == "milestones" {
									x = strings.Split(x, "|")[0]
								}
								o = append(o, x)
							}
							shown := o
							if len(shown) > 6 {
								shown = shown[:6]
							}
							opts = ": " + strings.Join(shown, " / ")
							if len(o) > 6 {
								opts += fmt.Sprintf(" / … (%d)", len(o))
							}
							if m.ProposedFrom != nil {
								opts += " (PROPOSED, confirm)"
							}
						}
					}
					link := ""
					if m.LinkToName != nil && *m.LinkToName != "" {
						link = fmt.Sprintf(" -> %q", *m.LinkToName)
					} else if v, ok := d.Props["link_to"]; ok && Stringify(v) != "" {
						link = " -> form " + Stringify(v)
					}
					flags := []string{}
					if d.Required {
						flags = append(flags, "required")
					}
					if d.Duplicate {
						flags = append(flags, "duplicate check")
					}
					fl := ""
					if len(flags) > 0 {
						fl = " (" + strings.Join(flags, ", ") + ")"
					}
					cells = append(cells, fmt.Sprintf("%s [%s%s%s]%s", d.Label, TypeName(d.Type), opts, link, fl))
				}
				lines = append(lines, fmt.Sprintf("    %2d. %s", ri+1, strings.Join(cells, "  |  ")))
			}
		}
		if rules := DescribeRules(f.Design.Rules, f.Design.Sections); len(rules) > 0 {
			lines = append(lines, "  Rules (form logic)")
			for _, r := range rules {
				lines = append(lines, "    - "+r)
			}
		}
		lines = append(lines, "")
	}
	return strings.TrimRight(strings.Join(lines, "\n"), " \n\t")
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

func ProblemsText(problems []Problem) string {
	head := map[string]string{"error": "ERRORS (fix the spec)", "needs": "NEEDS AN ANSWER (ask the user)", "warning": "WARNINGS (tell the user; nothing to fix)"}
	out := []string{}
	for _, level := range []string{"error", "needs", "warning"} {
		ps := []Problem{}
		for _, p := range problems {
			if p.Level == level {
				ps = append(ps, p)
			}
		}
		if len(ps) == 0 {
			continue
		}
		out = append(out, fmt.Sprintf("%s: %d", head[level], len(ps)))
		for _, p := range ps {
			line := "  - "
			if p.Path != "" {
				line += p.Path + ": "
			}
			line += p.Message
			if p.Fix != "" {
				line += "\n      Fix: " + p.Fix
			}
			out = append(out, line)
		}
	}
	return strings.Join(out, "\n")
}

func SummaryLine(c *Compiled) string {
	n := 0
	for _, f := range c.Forms {
		n += len(f.Design.Fields())
	}
	st := "READY to build"
	if c.Counts["error"] > 0 {
		st = "NOT READY: fix the errors"
	} else if c.Counts["needs"] > 0 {
		st = "NOT READY: ask the user the questions below"
	}
	return fmt.Sprintf("%d form%s, %d fields. %d error(s), %d question(s), %d warning(s). %s.", len(c.Forms), plural(len(c.Forms)), n, c.Counts["error"], c.Counts["needs"], c.Counts["warning"], st)
}

// ── The toolkit's design file ───────────────────────────────────────────────

type FileDesign struct {
	*Design
	ParentName   string            `json:"parentName,omitempty"`
	ParentInFile string            `json:"parentInFile,omitempty"`
	LinkNames    map[string]string `json:"linkNames,omitempty"`
}

type DesignFile struct {
	Tool    string       `json:"tool"`
	Designs []FileDesign `json:"designs"`
}

func MakeDesignFile(c *Compiled) DesignFile {
	out := DesignFile{Tool: "apricot-form-builder", Designs: []FileDesign{}}
	for _, f := range c.Forms {
		d := FileDesign{Design: f.Design}
		if p := f.Parent; p != nil {
			if p.Name != nil {
				d.ParentName = *p.Name
			}
			if p.Form != nil && *p.Form < len(c.Forms) {
				d.ParentInFile = c.Forms[*p.Form].Name
			}
		}
		for id, m := range f.Meta {
			if m.LinkToName != nil && *m.LinkToName != "" {
				if d.LinkNames == nil {
					d.LinkNames = map[string]string{}
				}
				d.LinkNames[id] = *m.LinkToName
			}
		}
		out.Designs = append(out.Designs, d)
	}
	return out
}

// ── The Apricot script ──────────────────────────────────────────────────────

// Definition is the form_data for a design, as the server's alphaDefinition and formdata.ts make it.
// The script fills in the draft, sort order and parent GUID when it runs.
type Definition struct {
	FormData map[string]any `json:"formData"`
	Fields   []FieldMatch   `json:"fields"`
}

func MakeDefinition(d *Design, parentID int) (Definition, error) {
	name := strings.TrimSpace(d.Name)
	if name == "" {
		return Definition{}, fail("Enter a name for the form.")
	}
	if parentID == 0 {
		parentID = d.ParentID
	}
	sections, err := CleanSections(ToRequestSections(d.Sections))
	if err != nil {
		return Definition{}, err
	}
	fd, matches := BuildFormData(name, "", parentID, "", 0, sections)
	if err := ApplyFormProps(fd, d.FormProps, parentID > 0 || d.Tier2, matches); err != nil {
		return Definition{}, err
	}
	if err := ApplyRules(fd, ToRequestRules(d)); err != nil {
		return Definition{}, err
	}
	return Definition{FormData: fd, Fields: matches}, nil
}

// ToRequestRules: the design's rules with sections by name, leaving out any that point at a field or
// section the design no longer has (layout.ts toRequestRules, liveRules).
func ToRequestRules(d *Design) []Rule {
	guids, names := map[string]bool{}, map[string]string{}
	for _, s := range d.Sections {
		if _, seen := names[s.ID]; !seen {
			names[s.ID] = s.Name
		}
		for _, r := range s.Rows {
			for _, f := range r {
				guids[f.GUID] = true
			}
		}
	}
	out := []Rule{}
	for _, r := range d.Rules {
		live := true
		for _, c := range r.Conditions {
			live = live && guids[c.Field]
		}
		for _, a := range r.Actions {
			if a.Section != "" {
				_, ok := names[a.Section]
				live = live && ok
			} else {
				live = live && guids[a.Field]
			}
		}
		if !live {
			continue
		}
		x := Rule{Name: r.Name, Logic: r.Logic, Conditions: append([]DRuleCondition{}, r.Conditions...)}
		for _, a := range r.Actions {
			if a.Section != "" {
				x.Actions = append(x.Actions, DRuleAction{Section: names[a.Section], Action: a.Action})
			} else {
				x.Actions = append(x.Actions, DRuleAction{Field: a.Field, Action: a.Action})
			}
		}
		out = append(out, x)
	}
	return out
}

// ToRequestSections: each field with its row and column (layout.ts toRequestSections).
func ToRequestSections(sections []*DSection) []Section {
	out := []Section{}
	for _, s := range sections {
		fields := []FormField{}
		for row, r := range s.Rows {
			for col, f := range r {
				props := map[string]any{}
				for k, v := range f.Props {
					if strings.HasPrefix(k, "calc_field") && v == "" {
						continue
					}
					props[k] = v
				}
				st := f.Settings
				fields = append(fields, FormField{Label: f.Label, Type: f.Type, Required: f.Required, Duplicate: f.Duplicate, Options: f.Options, Row: row, Col: col, Settings: &st, Props: props, GUID: f.GUID})
			}
		}
		out = append(out, Section{Name: s.Name, Fields: fields})
	}
	return out
}

type ScriptLink struct {
	Index int    `json:"index"`
	Type  int    `json:"type"`
	Name  string `json:"name"`
}

type ScriptForm struct {
	Name   string       `json:"name"`
	Tier   int          `json:"tier"`
	Parent *ParentRef   `json:"parent,omitempty"`
	Def    Definition   `json:"def"`
	Links  []ScriptLink `json:"links"`
}

type ScriptData struct {
	ID      string       `json:"id"`
	Publish bool         `json:"publish"`
	Forms   []ScriptForm `json:"forms"`
}

// MakeScriptData: the definitions in creation order, parents pointing at positions in that order.
func MakeScriptData(c *Compiled, publish bool) (ScriptData, error) {
	order := CreationOrder(c.Forms)
	pos := map[int]int{}
	for i, fi := range order {
		pos[fi] = i
	}
	forms := []ScriptForm{}
	for _, fi := range order {
		f := c.Forms[fi]
		pid := 0
		if f.Parent != nil && f.Parent.ID != nil {
			pid = *f.Parent.ID
		}
		def, err := MakeDefinition(f.Design, pid)
		if err != nil {
			return ScriptData{}, fmt.Errorf("%s: %w", f.Name, err)
		}
		index := map[string]int{}
		for _, m := range def.Fields {
			index[m.GUID] = m.Index
		}
		links := []ScriptLink{}
		for _, d := range f.Design.Fields() {
			if m := f.Meta[d.ID]; m != nil && m.LinkToName != nil && *m.LinkToName != "" {
				links = append(links, ScriptLink{Index: index[d.GUID], Type: d.Type, Name: *m.LinkToName})
			}
		}
		parent := f.Parent
		if parent != nil && parent.Form != nil {
			parent = &ParentRef{Form: intp(pos[*parent.Form])}
		}
		forms = append(forms, ScriptForm{Name: f.Name, Tier: f.Tier, Parent: parent, Def: def, Links: links})
	}
	return ScriptData{ID: scriptID(c), Publish: publish, Forms: forms}, nil
}

// scriptID changes when the forms change, so a second run of the same script warns first. The same
// value as script.ts makes for the same spec.
func scriptID(c *Compiled) string {
	all := []any{}
	for _, f := range c.Forms {
		secs := []any{}
		for _, s := range f.Design.Sections {
			rows := []any{}
			for _, r := range s.Rows {
				cells := []any{}
				for _, d := range r {
					cells = append(cells, []any{d.Label, d.Type})
				}
				rows = append(rows, cells)
			}
			secs = append(secs, []any{s.Name, rows})
		}
		var parent any
		if f.Parent != nil {
			parent = f.Parent
		}
		all = append(all, []any{f.Name, f.Tier, parent, secs})
	}
	var h uint32 = 2166136261
	for _, u := range utf16.Encode([]rune(Marshal(all))) {
		h = (h ^ uint32(u)) * 16777619
	}
	return strconv.FormatUint(uint64(h), 36)
}

// MakeScript fills in the script template (built from script.ts) with the header and the data.
func MakeScript(d ScriptData) string {
	tpl, err := data.ReadFile("data/script-template.js")
	if err != nil {
		panic(err)
	}
	names := []string{}
	for _, f := range d.Forms {
		names = append(names, f.Name)
	}
	header := fmt.Sprintf("// Apricot form builder: creates %d form%s (%s).\n// Paste it into the console of a tab signed in to Apricot. It asks before it changes anything. It talks only\n// to the Apricot site in that tab, through the Form Designer's own calls, and reads no cookies.", len(d.Forms), plural(len(d.Forms)), strings.Join(names, ", "))
	s := strings.Replace(string(tpl), "/*__HEADER__*/", header, 1)
	return strings.Replace(s, "/*__DATA__*/null", Marshal(d), 1)
}

// Report is what check prints: the summary, a note about the file, the outline and the problems.
func Report(c *Compiled, note string) string {
	out := []string{SummaryLine(c)}
	if note != "" {
		out = append(out, note)
	}
	if len(c.Forms) > 0 {
		out = append(out, "", Outline(c))
	}
	if p := ProblemsText(c.Problems); p != "" {
		out = append(out, "", p)
	}
	return strings.Join(out, "\n")
}
