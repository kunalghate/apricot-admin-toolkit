package formkit

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
)

// The Go program must answer as the TypeScript formkit does. testdata/parity.golden.json is made by
// skill/test/parity.ts from the TypeScript side: run `bun skill/test/parity.ts` after changing either side.
type paritySpec struct {
	Name       string          `json:"name"`
	Spec       json.RawMessage `json:"spec"`
	Report     string          `json:"report"`
	DesignFile json.RawMessage `json:"designFile"`
	ScriptData json.RawMessage `json:"scriptData"`
	ScriptErr  string          `json:"scriptError"`
	NoScript   bool            `json:"noScript"`
}

type parityCapture struct {
	Name     string          `json:"name"`
	Capture  json.RawMessage `json:"capture"`
	FormName string          `json:"formName"`
	Spec     json.RawMessage `json:"spec"`
}

func loadParity(t *testing.T) (specs []paritySpec, captures []parityCapture) {
	b, err := os.ReadFile("testdata/parity.golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var g struct {
		Specs    []paritySpec    `json:"specs"`
		Captures []parityCapture `json:"captures"`
	}
	if err := json.Unmarshal(b, &g); err != nil {
		t.Fatal(err)
	}
	if len(g.Specs) < 100 || len(g.Captures) < 50 {
		t.Fatalf("golden has %d specs and %d captures; expected more", len(g.Specs), len(g.Captures))
	}
	return g.Specs, g.Captures
}

func guidCounter() func() string {
	n := 0
	return func() string { n++; return fmt.Sprintf("00000000-0000-4000-8000-%012d", n) }
}

// sameJSON compares two JSON texts as values: key order doesn't matter, numbers compare as numbers.
func sameJSON(t *testing.T, want json.RawMessage, got any) (bool, string) {
	t.Helper()
	gotText := []byte(Marshal(got))
	var a, b any
	if err := json.Unmarshal(want, &a); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(gotText, &b); err != nil {
		t.Fatal(err)
	}
	if reflect.DeepEqual(a, b) {
		return true, ""
	}
	return false, firstDiff(a, b, "")
}

func firstDiff(a, b any, path string) string {
	switch x := a.(type) {
	case map[string]any:
		y, ok := b.(map[string]any)
		if !ok {
			return fmt.Sprintf("%s: want %v, got %v", path, a, b)
		}
		for k := range x {
			if _, ok := y[k]; !ok {
				return fmt.Sprintf("%s.%s: missing", path, k)
			}
			if d := firstDiff(x[k], y[k], path+"."+k); d != "" {
				return d
			}
		}
		for k := range y {
			if _, ok := x[k]; !ok {
				return fmt.Sprintf("%s.%s: extra %v", path, k, y[k])
			}
		}
		return ""
	case []any:
		y, ok := b.([]any)
		if !ok || len(x) != len(y) {
			return fmt.Sprintf("%s: want %v, got %v", path, a, b)
		}
		for i := range x {
			if d := firstDiff(x[i], y[i], fmt.Sprintf("%s[%d]", path, i)); d != "" {
				return d
			}
		}
		return ""
	}
	if !reflect.DeepEqual(a, b) {
		return fmt.Sprintf("%s: want %v, got %v", path, a, b)
	}
	return ""
}

func TestParitySpecs(t *testing.T) {
	specs, _ := loadParity(t)
	keep := NewGUID
	defer func() { NewGUID = keep }()
	for _, c := range specs {
		t.Run(c.Name, func(t *testing.T) {
			value, err := Parse(c.Spec)
			if err != nil {
				t.Fatal(err)
			}
			g := guidCounter()
			NewGUID = g
			comp := Compile(value, g)
			if got := Report(comp, ""); got != c.Report {
				t.Fatalf("report differs:\n%s", lineDiff(c.Report, got))
			}
			errs, needs := 0, 0
			for _, p := range comp.Problems {
				switch p.Level {
				case "error":
					errs++
				case "needs":
					needs++
				}
			}
			if (errs == 0) != (len(c.DesignFile) > 0) {
				t.Fatalf("errors: %d, but the TypeScript side made a design file: %v", errs, len(c.DesignFile) > 0)
			}
			if errs > 0 {
				return
			}
			if ok, d := sameJSON(t, c.DesignFile, MakeDesignFile(comp)); !ok {
				t.Fatalf("design file differs: %s", d)
			}
			if c.NoScript {
				return
			}
			// Compared even with open questions (the tool makes no script then), to cover more cases.
			data, err := MakeScriptData(comp, true)
			if c.ScriptErr != "" || err != nil {
				if err == nil || c.ScriptErr == "" || !strings.HasSuffix(err.Error(), c.ScriptErr) {
					t.Fatalf("script data: TypeScript failed with %q, Go with %v (questions: %d)", c.ScriptErr, err, needs)
				}
				return
			}
			if ok, d := sameJSON(t, c.ScriptData, data); !ok {
				t.Fatalf("script data differs: %s", d)
			}
		})
	}
}

func TestParityCaptures(t *testing.T) {
	_, captures := loadParity(t)
	for _, c := range captures {
		t.Run(c.Name, func(t *testing.T) {
			var cap Capture
			if err := json.Unmarshal(c.Capture, &cap); err != nil {
				t.Fatal(err)
			}
			got := MarshalIndent(FromCapture(cap, c.FormName))
			want, err := Parse(c.Spec)
			if err != nil {
				t.Fatal(err)
			}
			// Exact text, so the key order matches too: it's what the model reads.
			if w := MarshalIndent(want); got != w {
				t.Fatalf("spec differs:\n%s", lineDiff(w, got))
			}
		})
	}
}

func lineDiff(want, got string) string {
	a, b := strings.Split(want, "\n"), strings.Split(got, "\n")
	for i := 0; i < len(a) || i < len(b); i++ {
		var x, y string
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		if x != y {
			return fmt.Sprintf("line %d\n want: %s\n  got: %s", i+1, x, y)
		}
	}
	return "(same lines)"
}
