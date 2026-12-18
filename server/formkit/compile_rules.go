package formkit

// The rules part of Compile: compile.ts makeRule, makeCondition, conditionValue and makeActions, with the
// same paths and messages.

import (
	"fmt"
	"regexp"
	"strings"
)

var ruleKeys = map[string]string{
	"name": "name", "title": "name", "label": "name",
	"when": "when", "if": "when", "conditions": "when", "condition": "when", "criteria": "when",
	"then": "then", "do": "then", "actions": "then", "action": "then", "effects": "then",
	"match": "match", "combine": "match", "join": "match",
	"logic": "logic", "conditionlogic": "logic", "conditionstatement": "logic", "expression": "logic",
	"note": "note", "notes": "note", "description": "note", "source": "note",
}

var conditionKeys = map[string]string{
	"field": "field", "question": "field", "ref": "field", "label": "field",
	"op": "op", "operator": "op", "comparison": "op", "test": "op",
	"value": "value", "values": "value", "answer": "value", "answers": "value",
	"is": "is", "equals": "is", "isnot": "isNot", "not": "isNot", "anyof": "anyOf", "in": "anyOf", "oneof": "anyOf", "noneof": "noneOf", "notin": "noneOf",
}

var actionKeys = map[string]string{"action": "action", "do": "action", "verb": "action", "type": "action", "field": "field", "fields": "field", "section": "section", "sections": "section"}

var twoSplit = regexp.MustCompile(`(?i)\s*(?:\||\band\b|,)\s*`)

type ruleCompiler struct {
	add      func(level, path, message, fix, form, field string)
	form     string
	refs     map[string][]*DField
	meta     map[string]*FieldMeta
	sections func() []*DSection
}

// ref finds a field by label or ref, as findRef does, with the rule's name in the message.
func (rc *ruleCompiler) ref(ref, path, rname string) *DField {
	hits := rc.refs[Loose(ref)]
	if len(hits) == 1 {
		return hits[0]
	}
	if len(hits) > 1 {
		rc.add("error", path, fmt.Sprintf(`Rule "%s": more than one field is called "%s".`, rname, ref), `Give one of them a "ref" and use that.`, rc.form, "")
	} else {
		rc.add("error", path, fmt.Sprintf(`Rule "%s": no field on this form is called "%s".`, rname, ref), "Use the label or ref of a field on the same form.", rc.form, "")
	}
	return nil
}

func secureField(f *DField) bool {
	v, ok := f.Props["secure_field"]
	if !ok {
		return false
	}
	switch x := v.(type) {
	case int:
		return x == 1
	case float64:
		return x == 1
	case string:
		return x == "1"
	}
	return false
}

// keyed reads an object's keys through a table of names, keeping the first value of each and warning
// about the rest.
func keyed(o *Obj, table map[string]string, warn func(k string)) map[string]any {
	out := map[string]any{}
	for _, k := range o.Keys {
		key, ok := table[Loose(k)]
		if !ok {
			warn(k)
			continue
		}
		if _, seen := out[key]; !seen {
			out[key] = o.Vals[k]
		}
	}
	return out
}

func (rc *ruleCompiler) rule(raw any, rp string, ri int) *DRule {
	o, ok := isObj(raw)
	if !ok {
		rc.add("error", rp, `Each rule must be an object with "when" and "then".`, "", rc.form, "")
		return nil
	}
	r := keyed(o, ruleKeys, func(k string) {
		rc.add("warning", rp+"."+k, fmt.Sprintf(`"%s" isn't a rule key, so it's ignored.`, k), "Rule keys: name, when, match, logic, then.", rc.form, "")
	})
	rname := str(r["name"])
	if rname == "" {
		rname = fmt.Sprintf("Rule %d", ri+1)
	}
	good := true
	list := func(v any) []any {
		if a, ok := isArr(v); ok {
			return a
		}
		if _, ok := isObj(v); ok {
			return []any{v}
		}
		return []any{}
	}
	conds, acts := list(r["when"]), list(r["then"])
	if len(conds) == 0 {
		rc.add("error", rp+".when", fmt.Sprintf(`Rule "%s" has no conditions.`, rname), `Add "when": [ { "field": "<field>", "op": "equals", "value": "<answer>" } ].`, rc.form, "")
		good = false
	}
	if len(acts) == 0 {
		rc.add("error", rp+".then", fmt.Sprintf(`Rule "%s" does nothing.`, rname), `Add "then": [ { "action": "show", "field": "<field>" } ].`, rc.form, "")
		good = false
	}
	conditions := []DRuleCondition{}
	for ci, c := range conds {
		if x := rc.condition(c, fmt.Sprintf("%s.when[%d]", rp, ci), rname); x != nil {
			conditions = append(conditions, *x)
		} else {
			good = false
		}
	}
	actions := []DRuleAction{}
	for ai, a := range acts {
		if x, ok := rc.actions(a, fmt.Sprintf("%s.then[%d]", rp, ai), rname); ok {
			actions = append(actions, x...)
		} else {
			good = false
		}
	}
	match := "all"
	if mv, has := r["match"]; has {
		match = Loose(str(mv))
	}
	if !hasStr([]string{"all", "any", "and", "or"}, match) {
		rc.add("error", rp+".match", fmt.Sprintf(`Rule "%s": match must be "all" or "any".`, rname), "", rc.form, "")
		good = false
	}
	logic := joinLogic(len(conds), match == "any" || match == "or")
	if lv, has := r["logic"]; has && str(lv) != "" {
		if l, ok := NormalizeLogic(str(lv), len(conds)); ok {
			logic = l
		} else {
			rc.add("error", rp+".logic", fmt.Sprintf(`Rule "%s": the logic "%s" isn't valid.`, rname, str(lv)), fmt.Sprintf(`Number the conditions 1 to %d in the order of "when", use each number, join them with "and" or "or", and use brackets when mixing the two: "1 and (2 or 3)".`, len(conds)), rc.form, "")
			good = false
		}
	}
	if !good {
		return nil
	}
	return &DRule{Name: str(r["name"]), Logic: logic, Conditions: conditions, Actions: actions}
}

func (rc *ruleCompiler) condition(raw any, cp, rname string) *DRuleCondition {
	o, ok := isObj(raw)
	if !ok {
		rc.add("error", cp, fmt.Sprintf(`Rule "%s": each condition must be an object: { "field": …, "op": …, "value": … }.`, rname), "", rc.form, "")
		return nil
	}
	c := keyed(o, conditionKeys, func(k string) {
		rc.add("warning", cp+"."+k, fmt.Sprintf(`"%s" isn't a condition key, so it's ignored.`, k), "Condition keys: field, op, value.", rc.form, "")
	})
	word, value := "", any(nil)
	if v, has := c["op"]; has {
		word, value = str(v), c["value"]
	} else if v, has := c["is"]; has {
		word, value = "equals", v
	} else if v, has := c["isNot"]; has {
		word, value = "not equals", v
	} else if v, has := c["anyOf"]; has {
		word, value = "any of", v
	} else if v, has := c["noneOf"]; has {
		word, value = "none of", v
	}
	fref := str(c["field"])
	if fref == "" {
		rc.add("error", cp+".field", fmt.Sprintf(`Rule "%s": a condition doesn't say which field it tests.`, rname), `Write { "field": "<label or ref>", "op": "equals", "value": "<answer>" }.`, rc.form, "")
		return nil
	}
	target := rc.ref(fref, cp+".field", rname)
	if target == nil {
		return nil
	}
	kind, known := RuleKind[target.Type]
	tl := TypeName(target.Type)
	if TypeByID(target.Type) == nil {
		tl = fmt.Sprintf("type %d", target.Type)
	}
	if !known {
		rc.add("error", cp+".field", fmt.Sprintf(`Rule "%s": rules made here can't test a %s field ("%s").`, rname, tl, target.Label), "Leave the rule out, and note on the field what shows it, to set up in Apricot.", rc.form, target.Label)
		return nil
	}
	if secureField(target) {
		rc.add("error", cp+".field", fmt.Sprintf(`Rule "%s": "%s" is a secure field. Apricot doesn't allow secure fields in form logic.`, rname, target.Label), "", rc.form, target.Label)
		return nil
	}
	if word == "" {
		rc.add("error", cp+".op", fmt.Sprintf(`Rule "%s": the condition on "%s" has no "op".`, rname, target.Label), fmt.Sprintf("Use one of: %s.", strings.Join(OpsFor(kind), ", ")), rc.form, target.Label)
		return nil
	}
	op := FindOp(word)
	if op == nil {
		rc.add("error", cp+".op", fmt.Sprintf(`Rule "%s": "%s" isn't an operator.`, rname, word), fmt.Sprintf("Use one of: %s.", strings.Join(OpsFor(kind), ", ")), rc.form, target.Label)
		return nil
	}
	if !hasStr(op.Kinds, kind) {
		extra := ""
		if kind == "date" {
			extra = " Rules made here compare dates only with today or a number of days; set other date rules in Apricot."
		}
		rc.add("error", cp+".op", fmt.Sprintf(`Rule "%s": a %s field can't be tested with "%s".`, rname, tl, op.Name), fmt.Sprintf("Use one of: %s.%s", strings.Join(OpsFor(kind), ", "), extra), rc.form, target.Label)
		return nil
	}
	v, ok := rc.value(op, kind, target, value, cp, rname)
	if !ok {
		return nil
	}
	return &DRuleCondition{Field: target.GUID, Op: cmpOf(op, kind), Not: op.Not, Value: v}
}

func (rc *ruleCompiler) value(o *OpDef, kind string, target *DField, raw any, cp, rname string) (string, bool) {
	known := true
	if m := rc.meta[target.ID]; m != nil && m.UnknownOptions != nil {
		known = false
	}
	opts := optionPairs(target)
	fail := func(message, fix string) (string, bool) {
		rc.add("error", cp+".value", fmt.Sprintf(`Rule "%s": %s`, rname, message), fix, rc.form, target.Label)
		return "", false
	}
	choice := func(x any) (string, bool) {
		s := str(x)
		for _, p := range opts {
			if p.label == s {
				return p.value, true
			}
		}
		for _, p := range opts {
			if Loose(p.label) == Loose(s) {
				return p.value, true
			}
		}
		if kind == "masked" {
			for _, p := range opts {
				if p.value == s {
					return p.value, true
				}
			}
		}
		if !known {
			return s, true
		}
		names := []string{}
		for _, p := range opts {
			names = append(names, `"`+p.label+`"`)
		}
		return fail(fmt.Sprintf(`"%s" has no option "%s".`, target.Label, s), fmt.Sprintf("Its options: %s.", strings.Join(names, ", ")))
	}
	number := func(x any) (string, bool) {
		if numberRe.MatchString(str(x)) {
			return str(x), true
		}
		return fail(fmt.Sprintf(`"%s" needs a number, not %s.`, o.Name, Marshal(x)), "")
	}
	clock := func(x any) (string, bool) {
		if t, ok := time24(str(x)); ok {
			return t, true
		}
		return fail(fmt.Sprintf("%s isn't a time.", Marshal(x)), `Write it like "14:30" or "2:30 PM".`)
	}
	switch o.Value {
	case "none":
		return "", true
	case "checked":
		if len(opts) != 1 {
			return fail(fmt.Sprintf(`"checked" is for a single tick box. "%s" has %d options.`, target.Label, len(opts)), `Use "any of" with the options that count.`)
		}
		return opts[0].value, true
	case "days":
		s := str(raw)
		if !allDigits.MatchString(s) || jsNumber(s) < 1 {
			return fail(fmt.Sprintf(`"%s" needs a number of days, 1 or more.`, o.Name), "")
		}
		return numText(jsNumber(s)), true
	case "one":
		x := raw
		if a, ok := isArr(x); ok {
			if len(a) != 1 {
				fix := ""
				if hasStr(choiceKind, kind) {
					fix = `Use "any of" for several.`
				}
				return fail(fmt.Sprintf(`"%s" takes one value.`, o.Name), fix)
			}
			x = a[0]
		}
		if x == nil || str(x) == "" {
			fix := `Write "value".`
			if o.Cmp == "=" {
				fix = `Write "value", or use "is empty".`
			}
			return fail(fmt.Sprintf(`"%s" needs a value.`, o.Name), fix)
		}
		if kind == "time" {
			return clock(x)
		}
		if o.Cmp == "=" && hasStr(choiceKind, kind) {
			return choice(x)
		}
		if kind == "number" || kind == "masked" {
			return number(x)
		}
		return str(x), true
	case "list":
		var list []any
		if a, ok := isArr(raw); ok {
			list = a
		} else if raw != nil && str(raw) != "" {
			list = []any{raw}
		}
		if len(list) == 0 {
			return fail(fmt.Sprintf(`"%s" needs a list of options.`, o.Name), `Write "value": [ "<option>", … ].`)
		}
		out := []string{}
		for _, x := range list {
			v, ok := choice(x)
			if !ok {
				return "", false
			}
			if !hasStr(out, v) {
				out = append(out, v)
			}
		}
		return strings.Join(out, "|"), true
	}
	// two
	var pair []any
	if a, ok := isArr(raw); ok {
		pair = a
	} else if s, ok := raw.(string); ok {
		for _, p := range twoSplit.Split(s, -1) {
			pair = append(pair, p)
		}
	}
	if len(pair) != 2 {
		return fail(fmt.Sprintf(`"%s" needs two values: [low, high].`, o.Name), "")
	}
	read := number
	if kind == "time" {
		read = clock
	}
	a, ok := read(pair[0])
	if !ok {
		return "", false
	}
	b, ok := read(pair[1])
	if !ok {
		return "", false
	}
	return a + "|" + b, true
}

func (rc *ruleCompiler) actions(raw any, ap, rname string) ([]DRuleAction, bool) {
	fail := func(message, fix string) ([]DRuleAction, bool) {
		rc.add("error", ap, fmt.Sprintf(`Rule "%s": %s`, rname, message), fix, rc.form, "")
		return nil, false
	}
	o, ok := isObj(raw)
	if !ok {
		return fail(`each action must be an object: { "action": "show", "field": … }.`, "")
	}
	names := func(v any) []string {
		out := []string{}
		if a, ok := isArr(v); ok {
			for _, x := range a {
				if s := str(x); s != "" {
					out = append(out, s)
				}
			}
		} else if s := str(v); s != "" {
			out = append(out, s)
		}
		return out
	}
	hide := func() ([]DRuleAction, bool) {
		return fail("Apricot's rules can't hide anything, only show. A field or section that a rule shows starts hidden.", `Turn the rule round: "show" it when it should be seen.`)
	}
	type target struct{ on, name string }
	targets := []target{}
	key := func(k string) string { return actionKeys[Loose(k)] }
	var actionV any
	hasAction := false
	for _, k := range o.Keys {
		if key(k) == "action" {
			actionV, hasAction = o.Vals[k], true
			break
		}
	}
	word := ""
	if hasAction {
		if Loose(str(actionV)) == "hide" {
			return hide()
		}
		word = findAction(str(actionV))
		if word == "" {
			return fail(fmt.Sprintf(`"%s" isn't an action.`, str(actionV)), "Use show, require, lock or highlight on a field; show, expand, scroll to, require or lock on a section.")
		}
		for _, k := range o.Keys {
			switch key(k) {
			case "field", "section":
				for _, n := range names(o.Vals[k]) {
					targets = append(targets, target{key(k), n})
				}
			case "action":
			default:
				rc.add("warning", ap+"."+k, fmt.Sprintf(`"%s" isn't an action key, so it's ignored.`, k), "Action keys: action, field, section.", rc.form, "")
			}
		}
		if len(targets) == 0 {
			return fail(fmt.Sprintf(`the action "%s" doesn't say which field or section.`, word), fmt.Sprintf(`Write { "action": "%s", "field": "<label or ref>" } or { "action": "%s", "section": "<section name>" }.`, word, word))
		}
	} else {
		short := ""
		for _, k := range o.Keys {
			if Loose(k) == "hide" || findAction(k) != "" {
				short = k
				break
			}
		}
		if short == "" {
			return fail(`an action has no "action".`, `Write { "action": "show", "field": "<label or ref>" }.`)
		}
		if Loose(short) == "hide" {
			return hide()
		}
		word = findAction(short)
		for _, n := range names(o.Vals[short]) {
			targets = append(targets, target{"either", n})
		}
		if len(targets) == 0 {
			return fail(fmt.Sprintf(`the action "%s" doesn't say which field or section.`, word), "")
		}
	}
	out := []DRuleAction{}
	for _, t := range targets {
		var field *DField
		var section *DSection
		if t.on == "section" || (t.on == "either" && len(rc.refs[Loose(t.name)]) == 0) {
			for _, s := range rc.sections() {
				if Loose(s.Name) == Loose(t.name) {
					section = s
					break
				}
			}
			if section == nil {
				what, fix := "section", "Use a section's name."
				if t.on == "either" {
					what, fix = "field or section", "Use the label or ref of a field, or the name of a section."
				}
				return fail(fmt.Sprintf(`no %s on this form is called "%s".`, what, t.name), fix)
			}
		} else {
			field = rc.ref(t.name, ap, rname)
			if field == nil {
				return nil, false
			}
		}
		if field != nil {
			action, ok := fieldAction[word]
			if !ok {
				return fail(fmt.Sprintf(`"%s" works on sections, not fields.`, word), fmt.Sprintf(`Use show, require, lock or highlight on "%s".`, field.Label))
			}
			if secureField(field) {
				return fail(fmt.Sprintf(`"%s" is a secure field. Apricot doesn't allow secure fields in form logic.`, field.Label), "")
			}
			if action == "unhide" {
				field.Settings.Hidden = true
			}
			out = append(out, DRuleAction{Field: field.GUID, Action: action})
		} else {
			action, ok := sectionAction[word]
			if !ok {
				return fail(fmt.Sprintf(`"%s" works on fields, not sections.`, word), fmt.Sprintf(`Use show, expand, scroll to, require or lock on "%s".`, section.Name))
			}
			out = append(out, DRuleAction{Section: section.ID, Action: action})
		}
	}
	return out, true
}

// nameRules checks that named rules differ, and names the others after what they do first ("Show Branch").
func nameRules(rules []*DRule, paths []string, sections []*DSection, dup func(path, msg string)) {
	key := func(n string) string { return strings.ToLower(strings.TrimSpace(wsRun.ReplaceAllString(n, " "))) }
	seen := map[string]bool{}
	for i, r := range rules {
		if r.Name == "" {
			continue
		}
		if seen[key(r.Name)] {
			dup(paths[i]+".name", fmt.Sprintf(`Two rules are named "%s".`, r.Name))
		}
		seen[key(r.Name)] = true
	}
	for _, r := range rules {
		if r.Name != "" {
			continue
		}
		a := r.Actions[0]
		word := actionWord(a.Action, a.Section != "")
		what := ""
		if a.Section != "" {
			for _, s := range sections {
				if s.ID == a.Section {
					what = s.Name
					break
				}
			}
		} else {
		find:
			for _, s := range sections {
				for _, row := range s.Rows {
					for _, f := range row {
						if f.GUID == a.Field {
							what = f.Label
							break find
						}
					}
				}
			}
		}
		base := strings.ToUpper(word[:1]) + word[1:] + " " + what
		n := base
		for k := 2; seen[key(n)]; k++ {
			n = fmt.Sprintf("%s (%d)", base, k)
		}
		r.Name = n
		seen[key(n)] = true
	}
}
