package formkit

// The field types, their settings and the form settings. data/catalog.json is written by
// scripts/build-skill.ts from the TypeScript sources (src/formkit/fieldtypes.ts, builtin-catalog.ts,
// layout.ts), so the page and this program read the same lists.

import (
	"embed"
	"encoding/json"
	"sort"
	"strconv"
	"strings"
)

//go:embed data
var data embed.FS

type TypeInfo struct {
	ID      int      `json:"id"`
	Label   string   `json:"label"`
	Group   string   `json:"group"`
	Use     string   `json:"use"`
	Aliases []string `json:"aliases"`
	Setup   string   `json:"setup,omitempty"`
}

type Choice struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// PropDef is one of a field type's own settings, as the Form Designer's panel has it.
type PropDef struct {
	Property string   `json:"property"`
	Kind     string   `json:"kind"`
	Label    string   `json:"label"`
	Default  any      `json:"default"`
	Choices  []Choice `json:"choices,omitempty"`
	Ref      string   `json:"ref,omitempty"`
}

type FormSettingDef struct {
	Key     string   `json:"key"`
	Label   string   `json:"label"`
	Kind    string   `json:"kind"`
	Default any      `json:"default"`
	Choices []Choice `json:"choices,omitempty"`
	Tier2   bool     `json:"tier2,omitempty"`
}

type CalcSlot struct {
	Key   string `json:"key"`
	Ref   string `json:"ref"`
	Label string `json:"label"`
}

type CalcInput struct {
	Slots []CalcSlot `json:"slots"`
	More  bool       `json:"more,omitempty"`
}

type catalogFile struct {
	Types        []TypeInfo           `json:"types"`
	Settings     map[string][]PropDef `json:"settings"`
	OrgSettings  []string             `json:"orgSettings"`
	FormSettings []FormSettingDef     `json:"formSettings"`
	CalcInputs   map[string]CalcInput `json:"calcInputs"`
	RefTypes     map[string][]int     `json:"refTypes"`
	LookupParts  []string             `json:"lookupParts"`
}

var (
	Types        []TypeInfo
	FormSettings []FormSettingDef
	OrgSettings  = map[string]bool{}
	CalcInputs   = map[int]CalcInput{}
	RefTypes     map[string][]int
	lookupParts  []string
	settings     map[string][]PropDef
	byID         = map[int]*TypeInfo{}
	// typeIndex: every name for a type, loose, in the order the page's lookup has them (fieldtypes.ts).
	typeIndex []indexEntry
	typeKey   = map[string]int{}
)

type indexEntry struct {
	key string
	id  int
}

func init() {
	raw, err := data.ReadFile("data/catalog.json")
	if err != nil {
		panic(err)
	}
	var c catalogFile
	if err := json.Unmarshal(raw, &c); err != nil {
		panic(err)
	}
	Types, FormSettings, RefTypes, lookupParts, settings = c.Types, c.FormSettings, c.RefTypes, c.LookupParts, c.Settings
	for _, s := range c.OrgSettings {
		OrgSettings[s] = true
	}
	for k, v := range c.CalcInputs {
		n, _ := strconv.Atoi(k)
		CalcInputs[n] = v
	}
	set := func(k string, id int) {
		if _, ok := typeKey[k]; !ok {
			typeIndex = append(typeIndex, indexEntry{k, id})
		} else {
			for i := range typeIndex {
				if typeIndex[i].key == k {
					typeIndex[i].id = id
				}
			}
		}
		typeKey[k] = id
	}
	for i := range Types {
		t := &Types[i]
		byID[t.ID] = t
		set(Loose(t.Label), t.ID)
		set(strconv.Itoa(t.ID), t.ID)
	}
	for _, t := range Types {
		for _, a := range t.Aliases {
			if _, ok := typeKey[Loose(a)]; !ok {
				set(Loose(a), t.ID)
			}
		}
	}
}

func TypeByID(id int) *TypeInfo { return byID[id] }

// TypeName is a type's label, or "Type N".
func TypeName(id int) string {
	if t := byID[id]; t != nil {
		return t.Label
	}
	return "Type " + strconv.Itoa(id)
}

// FindType finds a type by its ID, name or another name for it.
func FindType(v any) *TypeInfo {
	switch x := v.(type) {
	case int:
		return byID[x]
	case string:
		if id, ok := typeKey[Loose(x)]; ok {
			return byID[id]
		}
		return nil
	}
	if isNumber(v) {
		f := jsNumber(v)
		if f == float64(int(f)) {
			return byID[int(f)]
		}
	}
	return nil
}

// NearTypes: the closest type names, for "did you mean".
func NearTypes(v string, n int) []string {
	key := Loose(v)
	type scored struct {
		label string
		d     float64
	}
	list := []scored{}
	for _, e := range typeIndex {
		if digits.MatchString(e.key) {
			continue
		}
		d := float64(distance(key, e.key)) / float64(max(len(key), len(e.key), 1))
		if strings.Contains(e.key, key) || strings.Contains(key, e.key) {
			d /= 2
		}
		list = append(list, scored{byID[e.id].Label, d})
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].d < list[j].d })
	out := []string{}
	seen := map[string]bool{}
	for _, s := range list {
		if !seen[s.label] {
			seen[s.label] = true
			out = append(out, s.label)
		}
		if len(out) == n {
			break
		}
	}
	return out
}

func distance(a, b string) int {
	dp := make([]int, len(b)+1)
	for i := range dp {
		dp[i] = i
	}
	for i := 1; i <= len(a); i++ {
		prev := dp[0]
		dp[0] = i
		for j := 1; j <= len(b); j++ {
			tmp := dp[j]
			c := 1
			if a[i-1] == b[j-1] {
				c = 0
			}
			dp[j] = min(dp[j]+1, dp[j-1]+1, prev+c)
			prev = tmp
		}
	}
	return dp[len(b)]
}

// TypeSettings: a type's own settings, as the Form Designer's panel shows them.
func TypeSettings(id int) []PropDef { return settings[strconv.Itoa(id)] }

func canDuplicate(t int, tier2 bool) bool { return HoldsValue(t) && !(tier2 && Tier2NoDuplicate[t]) }

func defaultSettings(t int) FieldSettings { return FieldSettings{Searchable: HoldsValue(t)} }

// noRequiredParts: an Address Lookup that isn't required asks for none of its parts.
func noRequiredParts(t int) map[string]any {
	out := map[string]any{}
	if t == 69 {
		for _, p := range lookupParts {
			out["require_"+p] = 0
		}
	}
	return out
}

func refTypeOK(ref string, t int) bool {
	for _, x := range RefTypes[ref] {
		if x == t {
			return true
		}
	}
	return false
}

// Example: the example specs (tier1, tier2, both), from skill/examples.ts.
func Example() ([]byte, error) { return data.ReadFile("data/examples.json") }
