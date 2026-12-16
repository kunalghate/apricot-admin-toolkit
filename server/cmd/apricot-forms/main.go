// The Apricot form builder skill's program. Claude runs it to check a form spec and to make the editor
// page, the Apricot script and the toolkit's design file. One file per platform, nothing to install.
// Built by scripts/build-skill.ts into the skill's scripts/bin folder.
//
//	check <spec.json>                       problems and an outline; exit 1 while there are errors
//	build <spec.json> [--out dir] [--draft] the editor page, the Apricot script and a toolkit design file
//	types [words] | types --settings <type> the field types, or one type's settings
//	example [tier1|tier2|both]              an example spec
//	capture-script                          the script that reads a form in another web-based system
//	from-capture <capture.json> [--name n]  a first spec from that script's output
//	options-from-csv <file.csv> <column>    the distinct values of a column (an export of the old system)
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/kunalghate/apricot-admin-toolkit/server/formkit"
)

var (
	args  []string
	flags = map[string]string{}
)

func fail(msg string) {
	fmt.Println(msg)
	os.Exit(1)
}

func main() {
	cmd := ""
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	rest := []string{}
	if len(os.Args) > 2 {
		rest = os.Args[2:]
	}
	for i := 0; i < len(rest); i++ {
		a := rest[i]
		if strings.HasPrefix(a, "--") {
			if i+1 < len(rest) && !strings.HasPrefix(rest[i+1], "--") && (a == "--out" || a == "--name" || a == "--settings") {
				flags[a] = rest[i+1]
				i++
			} else {
				flags[a] = "true"
			}
		} else {
			args = append(args, a)
		}
	}
	arg := func(i int) string {
		if i < len(args) {
			return args[i]
		}
		return ""
	}

	switch cmd {
	case "check":
		if arg(0) == "" {
			fail("Usage: check <spec.json>")
		}
		value, note := readSpec(arg(0))
		c := formkit.Compile(value, nil)
		fmt.Println(formkit.Report(c, note))
		if c.Counts["error"] > 0 {
			os.Exit(1)
		}

	case "build":
		if arg(0) == "" {
			fail("Usage: build <spec.json> [--out <folder>] [--draft]")
		}
		value, note := readSpec(arg(0))
		c := formkit.Compile(value, nil)
		fmt.Println(formkit.Report(c, note))
		if c.Counts["error"] > 0 {
			fail("\nNothing was built. Fix the errors, then run build again.")
		}
		out := flags["--out"]
		if out == "" {
			out = filepath.Dir(abs(arg(0)))
		}
		out = abs(out)
		if err := os.MkdirAll(out, 0o755); err != nil {
			fail(fmt.Sprintf("Can't make the folder %s: %v", out, err))
		}
		base := "form"
		if len(c.Forms) > 0 {
			base = slug(c.Forms[0].Name)
		}
		made := []string{}
		editor := false
		// The editor page: always, so the questions can be answered in it too.
		if tpl, ok := editorTemplate(); ok {
			spec := strings.ReplaceAll(formkit.Marshal(value), "<", `<`)
			html := strings.Replace(tpl, "/*__SPEC__*/null", spec, 1)
			write(filepath.Join(out, base+"-editor.html"), html)
			editor = true
			made = append(made, base+"-editor.html   Open it in a browser to review the forms, drag fields, change settings and copy the script.")
		}
		// The toolkit's form designs (Forms page > Open a design file).
		write(filepath.Join(out, base+"-designs.json"), formkit.MarshalIndent(formkit.MakeDesignFile(c)))
		made = append(made, base+"-designs.json   For the Apricot Admin Toolkit: Forms page, Open a design file.")
		list := func() string {
			paths := make([]string, len(made))
			for i, m := range made {
				paths[i] = filepath.Join(out, m)
			}
			text := "Made:\n  " + strings.Join(paths, "\n  ")
			if editor {
				text += "\n\nGive the user only " + base + "-editor.html: it has the script and the design file. The other files are for when they ask."
			}
			return text
		}
		// The script, only when nothing is open.
		if n := c.Counts["needs"]; n > 0 {
			fmt.Printf("\n%s\n\nNo script yet: %d question(s) above need an answer. Ask the user, update the spec, and build again. Or the user can answer them in the editor page, which then makes the script.\n", list(), n)
			return
		}
		publish := flags["--draft"] == ""
		data, err := formkit.MakeScriptData(c, publish)
		if err != nil {
			fail("\nThe script couldn't be made: " + err.Error())
		}
		write(filepath.Join(out, base+"-apricot-script.js"), formkit.MakeScript(data))
		how := "creates and publishes"
		if !publish {
			how = "saves drafts only"
		}
		made = append(made, fmt.Sprintf("%s-apricot-script.js   Paste into the console of a tab signed in to Apricot (%s).", base, how))
		fmt.Println("\n" + list())

	case "types":
		types()

	case "example":
		which := arg(0)
		if which == "" {
			which = "both"
		}
		raw, _ := formkit.Example()
		ex, _ := formkit.Parse(raw)
		o := ex.(*formkit.Obj)
		v, ok := o.Get(which)
		if !ok {
			fail(fmt.Sprintf("Examples: %s.", strings.Join(o.Keys, ", ")))
		}
		fmt.Println(formkit.MarshalIndent(v))

	case "capture-script":
		fmt.Println(formkit.CaptureScript())

	case "from-capture":
		if arg(0) == "" {
			fail("Usage: from-capture <capture.json> [--name <form name>] [--out <spec.json>]")
		}
		value, _ := readSpec(arg(0))
		var cap formkit.Capture
		if err := json.Unmarshal([]byte(formkit.Marshal(value)), &cap); err != nil || cap.Fields == nil {
			fail(`That isn't the output of the capture script (no "fields" list).`)
		}
		spec := formkit.FromCapture(cap, flags["--name"])
		outPath := flags["--out"]
		if outPath == "" || outPath == "true" {
			outPath = filepath.Join(filepath.Dir(abs(arg(0))), "spec.json")
		}
		write(outPath, formkit.MarshalIndent(spec))
		notes := ""
		if len(cap.Notes) > 0 {
			notes = "\nNotes from the capture:\n  - " + strings.Join(cap.Notes, "\n  - ")
		}
		fmt.Printf("Wrote a first spec to %s from %d captured fields.%s\nReview it against the source: names, types, sections and options are guesses from the page. Its check:\n\n%s\n", outPath, len(cap.Fields), notes, formkit.Report(formkit.Compile(spec, nil), ""))

	case "options-from-csv":
		if len(args) < 2 {
			fail("Usage: options-from-csv <file.csv> <column name>")
		}
		optionsFromCSV(arg(0), arg(1))

	default:
		fmt.Println(`Apricot form builder tool. Commands:
  check <spec.json>                      show problems and an outline (exit 1 while there are errors)
  build <spec.json> [--out dir] [--draft] make the editor page, the Apricot script and a toolkit design file
  types [words]                          list field types (or search them; --all for every detail)
  types --settings <type>                one type's settings
  example [tier1|tier2|both]             an example spec
  capture-script                         the script that reads a form in another web-based system
  from-capture <capture.json>            a first spec from that script's output
  options-from-csv <file.csv> <column>   distinct values of a column in a data export`)
		if cmd != "" && cmd != "help" && cmd != "--help" {
			os.Exit(1)
		}
	}
}

func readFile(path string) []byte {
	b, err := os.ReadFile(path)
	if err != nil {
		fail(fmt.Sprintf("No file at %s.", path))
	}
	return b
}

func stripBOM(b []byte) []byte { return []byte(strings.TrimPrefix(string(b), "\uFEFF")) }

func readSpec(path string) (any, string) {
	v, note, err := formkit.ReadLenient(readFile(path))
	if err != nil {
		fail(fmt.Sprintf("%s isn't valid JSON: %v\nFix the JSON, then run the command again.", path, err))
	}
	return v, note
}

func write(path, text string) {
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		fail(fmt.Sprintf("Can't write %s: %v", path, err))
	}
}

func abs(p string) string {
	a, err := filepath.Abs(p)
	if err != nil {
		return p
	}
	return a
}

var slugRe = regexp.MustCompile(`[^a-z0-9]+`)

func slug(s string) string {
	s = strings.Trim(slugRe.ReplaceAllString(strings.ToLower(s), "-"), "-")
	if len(s) > 60 {
		s = s[:60]
	}
	if s == "" {
		return "form"
	}
	return s
}

// editorTemplate: assets/editor.html in the skill folder, found from where this program is.
func editorTemplate() (string, bool) {
	// Set by scripts/apricot-forms, which may run a copy of the program from elsewhere.
	if home := os.Getenv("APRICOT_FORMS_HOME"); home != "" {
		if b, err := os.ReadFile(filepath.Join(home, "assets", "editor.html")); err == nil {
			return string(b), true
		}
	}
	exe, err := os.Executable()
	if err != nil {
		return "", false
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		exe = real
	}
	dir := filepath.Dir(exe)
	for i := 0; i < 4; i++ {
		b, err := os.ReadFile(filepath.Join(dir, "assets", "editor.html"))
		if err == nil {
			return string(b), true
		}
		dir = filepath.Dir(dir)
	}
	return "", false
}

func types() {
	if st, ok := flags["--settings"]; ok && st != "true" {
		var t *formkit.TypeInfo
		if n, err := strconv.Atoi(st); err == nil {
			t = formkit.TypeByID(n)
		} else {
			t = formkit.FindType(st)
		}
		if t == nil {
			fail(fmt.Sprintf("No type %q. Did you mean %s?", st, strings.Join(formkit.NearTypes(st, 3), ", ")))
		}
		setup := ""
		if t.Setup != "" {
			setup = "\nIn Apricot afterwards: " + t.Setup
		}
		fmt.Printf("%s (type %d): %s%s\nSettings for \"settings\": { … } (name: kind, choices, Apricot's default):\n", t.Label, t.ID, t.Use, setup)
		for _, d := range formkit.TypeSettings(t.ID) {
			if d.Property == "restricted_description" {
				continue
			}
			how := ""
			switch {
			case formkit.OrgSettings[d.Property]:
				how = "  (set in Apricot, or with linkTo/inputs)"
			case d.Kind == "field":
				how = `  (use "inputs")`
			case d.Kind == "hidden":
				how = "  (set by Apricot)"
			}
			choices := ""
			if len(d.Choices) > 0 && !formkit.OrgSettings[d.Property] {
				cs := []string{}
				for _, c := range d.Choices {
					if c.Value == c.Label {
						cs = append(cs, c.Value)
					} else {
						cs = append(cs, c.Value+"="+c.Label)
					}
				}
				choices = " [" + strings.Join(cs, ", ") + "]"
			}
			fmt.Printf("  %s: %s%s, default %s  %q%s\n", d.Property, d.Kind, choices, formkit.Marshal(d.Default), d.Label, how)
		}
		fmt.Println("  Every field also has: searchable, quickView, hidden, readOnly, clearOnCopy, restricted, tooltip.")
		return
	}
	words := strings.ToLower(strings.Join(args, " "))
	_, all := flags["--all"]
	if words == "" && !all {
		// The short list: names and IDs by group. "types <words>" gives the details.
		group, line := "", []string{}
		flush := func() {
			if group != "" {
				fmt.Printf("%s: %s\n", group, strings.Join(line, ", "))
			}
		}
		for _, t := range formkit.Types {
			if t.Group != group {
				flush()
				group, line = t.Group, nil
			}
			line = append(line, fmt.Sprintf("%s (%d)", t.Label, t.ID))
		}
		flush()
		fmt.Println("\nDetails and other names: types <words> (several words search each one). Settings: types --settings \"<type>\". Everything: types --all.")
		return
	}
	matches := func(t formkit.TypeInfo, w string) bool {
		if f := formkit.FindType(w); f != nil && f.ID == t.ID {
			return true
		}
		for _, x := range append([]string{t.Label, t.Use}, t.Aliases...) {
			if strings.Contains(strings.ToLower(x), w) {
				return true
			}
		}
		return false
	}
	list := []formkit.TypeInfo{}
	for _, t := range formkit.Types {
		if words == "" || matches(t, words) {
			list = append(list, t)
		}
	}
	// Nothing for the whole phrase: search each word ("likert radio date").
	if len(list) == 0 && len(args) > 0 {
		for _, t := range formkit.Types {
			for _, w := range strings.Fields(words) {
				if len(w) < 3 {
					continue
				}
				f := formkit.FindType(w)
				if (f != nil && f.ID == t.ID) || regexp.MustCompile(`\b`+regexp.QuoteMeta(w)+`\b`).MatchString(strings.ToLower(t.Label)) {
					list = append(list, t)
					break
				}
			}
		}
	}
	group := ""
	for _, t := range list {
		if t.Group != group {
			group = t.Group
			fmt.Println("\n" + group)
		}
		needs := ""
		if t.Setup != "" {
			needs = " Needs: " + t.Setup
		}
		aliases := t.Aliases
		if len(aliases) > 8 {
			aliases = aliases[:8]
		}
		fmt.Printf("  %s (%d): %s%s\n      also called: %s\n", t.Label, t.ID, t.Use, needs, strings.Join(aliases, ", "))
	}
	if words == "" {
		fs := []string{}
		for _, d := range formkit.FormSettings {
			x := fmt.Sprintf("%s %q", d.Key, d.Label)
			if d.Tier2 {
				x += " (Tier 2)"
			}
			fs = append(fs, x)
		}
		fmt.Printf("\nForm settings (form \"settings\"): %s, description.\n", strings.Join(fs, ", "))
	}
	if len(list) == 0 {
		fmt.Printf("No type matches %q. Closest: %s.\n", words, strings.Join(formkit.NearTypes(words, 3), ", "))
	}
}

func optionsFromCSV(path, column string) {
	text := string(stripBOM(readFile(path)))
	rows := parseCSV(text)
	if len(rows) == 0 {
		fail("The file is empty.")
	}
	head := rows[0]
	col := -1
	for i, h := range head {
		if strings.EqualFold(strings.TrimSpace(h), strings.TrimSpace(column)) {
			col = i
			break
		}
	}
	if col < 0 {
		fail(fmt.Sprintf("No column %q. Columns: %s", column, strings.Join(head, ", ")))
	}
	counts := map[string]int{}
	order := []string{}
	for _, r := range rows[1:] {
		v := ""
		if col < len(r) {
			v = strings.TrimSpace(r[col])
		}
		if v == "" {
			continue
		}
		if _, ok := counts[v]; !ok {
			order = append(order, v)
		}
		counts[v]++
	}
	sort.SliceStable(order, func(i, j int) bool { return counts[order[i]] > counts[order[j]] })
	fmt.Printf("%d distinct values in %q (%d rows), most used first:\n", len(order), head[col], len(rows)-1)
	for i, v := range order {
		if i == 200 {
			break
		}
		fmt.Printf("  %d\t%s\n", counts[v], v)
	}
	if len(order) > 200 {
		fmt.Printf("  … and %d more. A list this long may suit a Text field better.\n", len(order)-200)
	}
}

// parseCSV reads comma, tab, semicolon or pipe separated text, with quotes.
func parseCSV(text string) [][]string {
	first := strings.SplitN(text, "\n", 2)[0]
	delim, best := ',', -1
	for _, d := range []rune{',', '\t', ';', '|'} {
		if n := strings.Count(first, string(d)); n > best {
			delim, best = d, n
		}
	}
	rows := [][]string{}
	row := []string{}
	var cell strings.Builder
	q := false
	rs := []rune(text)
	for i := 0; i < len(rs); i++ {
		ch := rs[i]
		switch {
		case q:
			if ch == '"' && i+1 < len(rs) && rs[i+1] == '"' {
				cell.WriteRune('"')
				i++
			} else if ch == '"' {
				q = false
			} else {
				cell.WriteRune(ch)
			}
		case ch == '"':
			q = true
		case ch == delim:
			row = append(row, cell.String())
			cell.Reset()
		case ch == '\n' || ch == '\r':
			if ch == '\r' && i+1 < len(rs) && rs[i+1] == '\n' {
				i++
			}
			row = append(row, cell.String())
			cell.Reset()
			rows = append(rows, row)
			row = []string{}
		default:
			cell.WriteRune(ch)
		}
	}
	if cell.Len() > 0 || len(row) > 0 {
		row = append(row, cell.String())
		rows = append(rows, row)
	}
	out := [][]string{}
	for _, r := range rows {
		for _, c := range r {
			if strings.TrimSpace(c) != "" {
				out = append(out, r)
				break
			}
		}
	}
	return out
}
