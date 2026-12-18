package formkit

// Form logic rules: what Apricot's Form Designer offers (its rule.js, rulecondition.js, ruleaction.js and the
// lists on its page, read from a capture on 2026-12-18), and the words a spec uses for them. A port of
// src/formkit/rules.ts.

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// DRule is one form logic rule (layout.ts DRule). Values are kept the way Apricot stores them.
type DRule struct {
	Name       string           `json:"name"`
	Logic      string           `json:"logic,omitempty"`
	Conditions []DRuleCondition `json:"conditions"`
	Actions    []DRuleAction    `json:"actions"`
}

type DRuleCondition struct {
	Field string `json:"field"`
	Op    string `json:"op"`
	Not   bool   `json:"not,omitempty"`
	Value string `json:"value,omitempty"`
}

// DRuleAction acts on a field (by GUID) or a section. In a design the section is its id; in a request
// (Rule), its name.
type DRuleAction struct {
	Field   string `json:"field,omitempty"`
	Section string `json:"section,omitempty"`
	Action  string `json:"action"`
}

// Rule is a rule as the server gets it (shared/types.ts AlphaRule): sections by name.
type Rule = DRule

// Comparisons the designer offers for each kind of field (its condition_type). Its Inverse box gives the
// opposite of each, with the same value.
var Comparisons = map[string][]string{
	"text":        {"=", "begins", "ends", "contains", "empty"},
	"select":      {"=", "begins", "ends", "contains", "empty", "in"},
	"number":      {"=", ">", "<", "between", "empty"},
	"time_diff":   {"=", ">", "<", "between", "empty", "in"},
	"date":        {"=", ">", "<", "between", "empty", "today", "thisweek", "thismonth", "thisyear", "last", "next"},
	"time":        {"=", ">", "<", "between", "empty", "earlier", "later"},
	"programs":    {"contains", "empty", "programs_matches_any", "programs_matches_all"},
	"multi":       {"begins", "ends", "contains", "empty", "multi_in", "all"},
	"masked":      {"=", ">", "<", "between", "empty", "in"},
	"masked_char": {"=", "begins", "ends", "contains", "empty", "in"},
	"link":        {"=", ">", "<", "between", "empty"},
	"empty":       {"empty"},
	"boolean":     {"empty"},
	"user":        {"active_user"},
}

var FieldActions = []string{"unhide", "require_field", "lock_field", "highlight"}
var SectionActions = []string{"unhide", "expand", "scroll", "require_fields", "lock_fields"}

// RuleKind is the kind of each field type rules can test (rules.ts RULE_KIND).
var RuleKind = map[int]string{
	1: "text", 4: "text", 7: "text", 8: "text", 9: "text", 11: "text", 91: "text",
	2: "number", 13: "number", 14: "number", 45: "number", 46: "number", 47: "number", 48: "number", 68: "number", 89: "number", 58: "number", 93: "number",
	17: "date", 92: "date", 56: "date", 57: "date",
	30: "time",
	22: "select", 24: "select",
	23: "multi", 26: "multi",
	62: "masked", 76: "masked", 77: "masked",
}

type OpDef struct {
	Name  string
	Cmp   string
	Not   bool
	Value string // one, list, two, days, none, checked
	Kinds []string
}

var (
	texty      = []string{"text", "select", "multi"}
	numberKind = []string{"number", "masked"}
	choiceKind = []string{"select", "multi", "masked"}
	allKinds   = []string{"text", "select", "multi", "number", "masked", "date", "time"}
)

// Ops are the spec's operators, in the order the reference lists them.
var Ops = []OpDef{
	{"equals", "=", false, "one", []string{"text", "select", "number", "masked", "time"}},
	{"not equals", "=", true, "one", []string{"text", "select", "number", "masked", "time"}},
	{"any of", "in", false, "list", choiceKind},
	{"none of", "in", true, "list", choiceKind},
	{"all of", "all", false, "list", []string{"multi"}},
	{"not all of", "all", true, "list", []string{"multi"}},
	{"checked", "multi_in", false, "checked", []string{"multi"}},
	{"contains", "contains", false, "one", texty},
	{"not contains", "contains", true, "one", texty},
	{"begins with", "begins", false, "one", texty},
	{"not begins with", "begins", true, "one", texty},
	{"ends with", "ends", false, "one", texty},
	{"not ends with", "ends", true, "one", texty},
	{"is empty", "empty", false, "none", allKinds},
	{"is not empty", "empty", true, "none", allKinds},
	{"greater than", ">", false, "one", numberKind},
	{"less than", "<", false, "one", numberKind},
	{"at least", "<", true, "one", numberKind},
	{"at most", ">", true, "one", numberKind},
	{"after", ">", false, "one", []string{"time"}},
	{"before", "<", false, "one", []string{"time"}},
	{"not after", ">", true, "one", []string{"time"}},
	{"not before", "<", true, "one", []string{"time"}},
	{"between", "between", false, "two", []string{"number", "masked", "time"}},
	{"not between", "between", true, "two", []string{"number", "masked", "time"}},
	{"today", "today", false, "none", []string{"date"}},
	{"not today", "today", true, "none", []string{"date"}},
	{"this week", "thisweek", false, "none", []string{"date"}},
	{"not this week", "thisweek", true, "none", []string{"date"}},
	{"this month", "thismonth", false, "none", []string{"date"}},
	{"not this month", "thismonth", true, "none", []string{"date"}},
	{"this year", "thisyear", false, "none", []string{"date"}},
	{"not this year", "thisyear", true, "none", []string{"date"}},
	{"within the last", "last", false, "days", []string{"date"}},
	{"not within the last", "last", true, "days", []string{"date"}},
	{"within the next", "next", false, "days", []string{"date"}},
	{"not within the next", "next", true, "days", []string{"date"}},
}

var opWords = map[string]string{
	"is": "equals", "eq": "equals", "equal": "equals", "equalto": "equals", "isequalto": "equals", "isequal": "equals",
	"isnot": "not equals", "notequal": "not equals", "notequalto": "not equals", "doesnotequal": "not equals", "ne": "not equals", "isnotequalto": "not equals", "differentfrom": "not equals",
	"in": "any of", "oneof": "any of", "isoneof": "any of", "isanyof": "any of", "matchesanyof": "any of", "anyof": "any of",
	"notin": "none of", "notoneof": "none of", "isnotoneof": "none of", "isnoneof": "none of", "doesnotmatchanyof": "none of", "noneof": "none of",
	"allof": "all of", "matchesallof": "all of", "includesall": "all of", "notallof": "not all of", "doesnotmatchallof": "not all of",
	"includes": "contains", "has": "contains", "doesnotcontain": "not contains", "notcontains": "not contains", "notinclude": "not contains", "doesnotinclude": "not contains", "excludes": "not contains",
	"beginswith": "begins with", "startswith": "begins with", "notbeginswith": "not begins with", "doesnotbeginwith": "not begins with", "doesnotstartwith": "not begins with", "notstartswith": "not begins with",
	"endswith": "ends with", "notendswith": "not ends with", "doesnotendwith": "not ends with",
	"empty": "is empty", "isempty": "is empty", "blank": "is empty", "isblank": "is empty", "unanswered": "is empty", "notanswered": "is empty", "isnotanswered": "is empty", "missing": "is empty",
	"notempty": "is not empty", "isnotempty": "is not empty", "notblank": "is not empty", "isnotblank": "is not empty", "hasavalue": "is not empty", "answered": "is not empty", "isanswered": "is not empty", "filled": "is not empty", "isfilled": "is not empty", "isfilledin": "is not empty",
	"gt": "greater than", "greaterthan": "greater than", "isgreaterthan": "greater than", "morethan": "greater than", "ismorethan": "greater than", "over": "greater than", "above": "greater than",
	"lt": "less than", "lessthan": "less than", "islessthan": "less than", "fewerthan": "less than", "under": "less than", "below": "less than",
	"gte": "at least", "atleast": "at least", "greaterthanorequal": "at least", "greaterthanorequalto": "at least", "minimum": "at least",
	"lte": "at most", "atmost": "at most", "lessthanorequal": "at most", "lessthanorequalto": "at most", "maximum": "at most",
	"isafter": "after", "laterthan": "after", "isbefore": "before", "earlierthan": "before",
	"isbetween": "between", "notbetween": "not between", "isnotbetween": "not between",
	"istoday": "today", "nottoday": "not today", "isnottoday": "not today",
	"withinlast": "within the last", "inthelast": "within the last", "inlast": "within the last", "withinthepast": "within the last", "inthepast": "within the last",
	"withinnext": "within the next", "inthenext": "within the next", "innext": "within the next",
	"notwithinlast": "not within the last", "notwithinnext": "not within the next",
	"ischecked": "checked", "ticked": "checked", "isticked": "checked", "selected": "checked", "isselected": "checked",
	"notchecked": "is empty", "isnotchecked": "is empty", "unchecked": "is empty", "notticked": "is empty", "isnotticked": "is empty",
}

var opSymbols = map[string]string{"=": "equals", "==": "equals", "===": "equals", "!=": "not equals", "<>": "not equals", "!==": "not equals", ">": "greater than", "<": "less than", ">=": "at least", "=>": "at least", "<=": "at most", "=<": "at most"}

var wsRun = regexp.MustCompile(`\s+`)

// FindOp is an operator from its name, another word for it or a symbol.
func FindOp(word string) *OpDef {
	t := strings.TrimSpace(word)
	name, ok := opSymbols[t]
	if !ok {
		name, ok = opWords[Loose(t)]
	}
	if !ok {
		name = wsRun.ReplaceAllString(strings.ToLower(t), " ")
	}
	for i := range Ops {
		if Ops[i].Name == name || Loose(Ops[i].Name) == Loose(name) {
			return &Ops[i]
		}
	}
	return nil
}

func hasStr(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// OpsFor lists the operators a kind of field offers, by name.
func OpsFor(kind string) []string {
	out := []string{}
	for _, o := range Ops {
		if hasStr(o.Kinds, kind) {
			out = append(out, o.Name)
		}
	}
	return out
}

func opOf(c DRuleCondition, kind string) *OpDef {
	cmp := c.Op
	if cmp == "multi_in" {
		cmp = "in"
	}
	for i := range Ops {
		o := &Ops[i]
		if o.Cmp == cmp && o.Not == c.Not && hasStr(o.Kinds, kind) && o.Value != "checked" {
			return o
		}
	}
	return nil
}

func cmpOf(o *OpDef, kind string) string {
	if o.Cmp == "in" && kind == "multi" {
		return "multi_in"
	}
	return o.Cmp
}

var actionWords = map[string]string{
	"show": "show", "unhide": "show", "display": "show", "reveal": "show", "appear": "show",
	"require": "require", "required": "require", "makerequired": "require", "mandatory": "require",
	"lock": "lock", "readonly": "lock", "makereadonly": "lock", "locked": "lock",
	"highlight": "highlight", "highlighted": "highlight", "flag": "highlight",
	"expand": "expand", "open": "expand", "unfold": "expand",
	"scrollto": "scroll to", "scroll": "scroll to", "jumpto": "scroll to", "goto": "scroll to",
}

func findAction(word string) string { return actionWords[Loose(word)] }

var fieldAction = map[string]string{"show": "unhide", "require": "require_field", "lock": "lock_field", "highlight": "highlight"}
var sectionAction = map[string]string{"show": "unhide", "expand": "expand", "scroll to": "scroll", "require": "require_fields", "lock": "lock_fields"}

// actionWord is the spec's word for a design action.
func actionWord(action string, section bool) string {
	m, order := fieldAction, []string{"show", "require", "lock", "highlight"}
	if section {
		m, order = sectionAction, []string{"show", "expand", "scroll to", "require", "lock"}
	}
	for _, k := range order {
		if m[k] == action {
			return k
		}
	}
	return action
}

var logicToken = regexp.MustCompile(`\d+|[a-z]+|\(|\)|[^\s\da-z()]+`)
var allDigits = regexp.MustCompile(`^\d+$`)

// NormalizeLogic checks the designer's Condition Logic and writes it its way ("1 and (2 or 3)"). ok is
// false when it isn't valid: every condition must be used, only those, and "and" and "or" can't mix
// without brackets.
func NormalizeLogic(logic string, n int) (string, bool) {
	toks := logicToken.FindAllString(strings.ToLower(logic), -1)
	i := 0
	used := map[int]bool{}
	out := []string{}
	tok := func() string {
		if i < len(toks) {
			return toks[i]
		}
		return "\x00"
	}
	var expr func() bool
	term := func() bool {
		t := tok()
		if t == "(" {
			out = append(out, "(")
			i++
			if !expr() {
				return false
			}
			if tok() != ")" {
				return false
			}
			out = append(out, ")")
			i++
			return true
		}
		if allDigits.MatchString(t) {
			k := jsNumber(t)
			if k < 1 || k > float64(n) {
				return false
			}
			used[int(k)] = true
			out = append(out, numText(k))
			i++
			return true
		}
		return false
	}
	expr = func() bool {
		if !term() {
			return false
		}
		joint := ""
		for tok() == "and" || tok() == "or" {
			if joint != "" && tok() != joint {
				return false
			}
			joint = tok()
			out = append(out, joint)
			i++
			if !term() {
				return false
			}
		}
		return true
	}
	if !expr() || i != len(toks) || len(used) != n {
		return "", false
	}
	s := strings.Join(out, " ")
	s = strings.ReplaceAll(strings.ReplaceAll(s, "( ", "("), " )", ")")
	return s, true
}

func joinLogic(n int, any bool) string {
	parts := []string{}
	for i := 1; i <= n; i++ {
		parts = append(parts, strconv.Itoa(i))
	}
	if any {
		return strings.Join(parts, " or ")
	}
	return strings.Join(parts, " and ")
}

type optionPair struct{ label, value string }

// optionPairs: a masked field's options as label and stored value; others, the label twice.
func optionPairs(f *DField) []optionPair {
	out := []optionPair{}
	for _, o := range f.Options {
		if o == "" {
			continue
		}
		if RuleKind[f.Type] != "masked" {
			out = append(out, optionPair{o, o})
			continue
		}
		i := strings.LastIndex(o, "|")
		if i < 0 {
			out = append(out, optionPair{o, o})
		} else {
			out = append(out, optionPair{o[:i], o[i+1:]})
		}
	}
	return out
}

var timeRe = regexp.MustCompile(`(?i)^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$`)

// time24 reads "14:30", "2:30 PM" or "2pm" as the designer's 24-hour "14:30".
func time24(s string) (string, bool) {
	m := timeRe.FindStringSubmatchIndex(strings.TrimSpace(s))
	if m == nil {
		return "", false
	}
	t := strings.TrimSpace(s)
	group := func(g int) (string, bool) {
		if m[2*g] < 0 {
			return "", false
		}
		return t[m[2*g]:m[2*g+1]], true
	}
	hs, _ := group(1)
	h, _ := strconv.Atoi(hs)
	min, hasMin := group(2)
	if !hasMin {
		min = "00"
	}
	if ap, ok := group(3); ok {
		if h < 1 || h > 12 {
			return "", false
		}
		h = h % 12
		if strings.ToLower(ap) == "p" {
			h += 12
		}
	} else if !hasMin {
		return "", false
	}
	mn, _ := strconv.Atoi(min)
	if h > 23 || mn > 59 {
		return "", false
	}
	return fmt.Sprintf("%02d:%s", h, min), true
}

var numberRe = regexp.MustCompile(`^-?\d+(\.\d+)?$`)

// specCondition is a design condition in the spec's words: its operator, and its value as a string,
// number or list (nil: none).
func specCondition(c DRuleCondition, f *DField) (string, any) {
	kind := ""
	if f != nil {
		kind = RuleKind[f.Type]
	}
	o := opOf(c, kind)
	if o == nil {
		op := c.Op
		if c.Not {
			op = "not " + op
		}
		if c.Value != "" {
			return op, c.Value
		}
		return op, nil
	}
	var pairs []optionPair
	if f != nil {
		pairs = optionPairs(f)
	}
	label := func(x string) string {
		for _, p := range pairs {
			if p.value == x {
				return p.label
			}
		}
		return x
	}
	num := func(x string) any {
		if numberRe.MatchString(x) {
			return jsNumber(x)
		}
		return x
	}
	v := c.Value
	switch o.Value {
	case "none", "checked":
		return o.Name, nil
	case "days":
		return o.Name, num(v)
	case "two":
		out := []any{}
		for _, x := range strings.Split(v, "|") {
			if kind == "time" {
				out = append(out, x)
			} else {
				out = append(out, num(x))
			}
		}
		return o.Name, out
	case "list":
		out := []any{}
		for _, x := range strings.Split(v, "|") {
			out = append(out, label(x))
		}
		return o.Name, out
	}
	if o.Cmp == "=" && (kind == "select" || kind == "masked") {
		return o.Name, label(v)
	}
	if kind == "number" || kind == "masked" {
		return o.Name, num(v)
	}
	return o.Name, v
}

// jsValue writes a spec value as JSON.stringify does.
func jsValue(v any) string {
	if f, ok := v.(float64); ok {
		return numText(f)
	}
	return Marshal(v)
}

func valueText(v any, op string) string {
	if v == nil {
		return ""
	}
	if list, ok := v.([]any); ok {
		parts := []string{}
		for _, x := range list {
			if strings.HasSuffix(op, "between") {
				if f, ok := x.(float64); ok {
					parts = append(parts, numText(f))
				} else {
					parts = append(parts, fmt.Sprint(x))
				}
			} else {
				parts = append(parts, jsValue(x))
			}
		}
		if strings.HasSuffix(op, "between") {
			return " " + strings.Join(parts, " and ")
		}
		return " " + strings.Join(parts, ", ")
	}
	if strings.Contains(op, "within") {
		if f, ok := v.(float64); ok {
			return " " + numText(f) + " days"
		}
		return " " + fmt.Sprint(v) + " days"
	}
	return " " + jsValue(v)
}

var digitRun = regexp.MustCompile(`\d+`)

// DescribeRules writes each rule in plain words (rules.ts describeRules).
func DescribeRules(rules []*DRule, sections []*DSection) []string {
	fields := map[string]*DField{}
	for _, s := range sections {
		for _, r := range s.Rows {
			for _, f := range r {
				fields[f.GUID] = f
			}
		}
	}
	secName := func(id string) string {
		for _, s := range sections {
			if s.ID == id {
				return s.Name
			}
		}
		return "(a section that's gone)"
	}
	out := []string{}
	for _, r := range rules {
		parts := []string{}
		for _, c := range r.Conditions {
			f := fields[c.Field]
			op, v := specCondition(c, f)
			label := "(a field that's gone)"
			if f != nil {
				label = f.Label
			}
			parts = append(parts, label+" "+op+valueText(v, op))
		}
		logic := r.Logic
		if logic == "" {
			logic = joinLogic(len(parts), false)
		}
		logic = digitRun.ReplaceAllStringFunc(logic, func(k string) string {
			n, err := strconv.Atoi(k)
			if err == nil && n >= 1 && n <= len(parts) {
				return parts[n-1]
			}
			return k
		})
		acts := []string{}
		for _, a := range r.Actions {
			if a.Section != "" {
				acts = append(acts, actionWord(a.Action, true)+" section "+secName(a.Section))
			} else {
				label := "(a field that's gone)"
				if f := fields[a.Field]; f != nil {
					label = f.Label
				}
				acts = append(acts, actionWord(a.Action, false)+" "+label)
			}
		}
		out = append(out, r.Name+": if "+logic+" -> "+strings.Join(acts, ", "))
	}
	return out
}

var conditionTypeRe = regexp.MustCompile(`condition_type\s*=\s*"([^"]*)"`)

// ConditionType is a field's kind for form logic, read from its addfield panel ("" when the panel has none).
func ConditionType(panel string) string {
	if m := conditionTypeRe.FindStringSubmatch(panel); m != nil {
		return m[1]
	}
	return ""
}

// RuleKindProblems lists the rule conditions in form_data whose comparison the designer doesn't offer for
// the field's kind (kinds by field GUID, from ConditionType), as the console script checks before saving.
func RuleKindProblems(fd map[string]any, kinds map[string]string) []string {
	maps := func(v any) []map[string]any {
		switch x := v.(type) {
		case []map[string]any:
			return x
		case []any:
			out := []map[string]any{}
			for _, e := range x {
				if m, ok := e.(map[string]any); ok {
					out = append(out, m)
				}
			}
			return out
		}
		return nil
	}
	labels := map[string]string{}
	for _, s := range maps(fd["sections"]) {
		for _, f := range maps(s["fields"]) {
			labels[Stringify(f["guid"])] = Stringify(f["label"])
		}
	}
	var out []string
	for _, r := range maps(fd["rules"]) {
		for _, c := range maps(r["rule_conditions"]) {
			guid, cmp := Stringify(c["field_guid"]), Stringify(c["comparison"])
			k := kinds[guid]
			list, known := Comparisons[k]
			if k == "" || !known || hasStr(list, cmp) {
				continue
			}
			out = append(out, fmt.Sprintf("Rule \"%s\": Apricot has no \"%s\" test for %s (a field of kind %s).", Stringify(r["name"]), cmp, labels[guid], k))
		}
	}
	return out
}
