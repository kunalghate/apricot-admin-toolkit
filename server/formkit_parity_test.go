package main

import (
	"encoding/json"
	"os"
	"regexp"
	"testing"
)

// The form builder skill builds form_data in TypeScript (src/formkit/formdata.ts) without this server.
// This test and tests/formkit-parity.test.ts build the same requests and must both match the golden
// file, so the two stay the same. Run with UPDATE_FORMKIT=1 to write the golden file again.

// UPDATE_FORMKIT=1 writes the golden file again.
var updateFormkit = func() *bool { b := os.Getenv("UPDATE_FORMKIT") == "1"; return &b }()

type formkitRequest struct {
	Name       string         `json:"name"`
	ParentID   int            `json:"parentId"`
	ParentGUID string         `json:"parentGuid"`
	SortOrder  int            `json:"sortOrder"`
	FormProps  map[string]any `json:"formProps"`
	Sections   []AlphaSection `json:"sections"`
	Rules      []AlphaRule    `json:"rules"`
}

var anyGUID = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)

// normalizeGUIDs names GUIDs G1, G2 … in the order they first appear in the JSON (keys sorted), so
// random GUIDs compare equal.
func normalizeGUIDs(b []byte) []byte {
	seen := map[string]string{}
	return anyGUID.ReplaceAllFunc(b, func(g []byte) []byte {
		k := string(g)
		if _, ok := seen[k]; !ok {
			seen[k] = "G" + itoa(len(seen)+1)
		}
		return []byte(seen[k])
	})
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestFormkitParity(t *testing.T) {
	raw, err := os.ReadFile("testdata/formkit-requests.json")
	if err != nil {
		t.Fatal(err)
	}
	var reqs []formkitRequest
	if err := json.Unmarshal(raw, &reqs); err != nil {
		t.Fatal(err)
	}
	out := []any{}
	for _, r := range reqs {
		sections, err := cleanSections(r.Sections)
		if err != nil {
			t.Fatal(err)
		}
		fd, matches := buildFormData(r.Name, "", r.ParentID, r.ParentGUID, r.SortOrder, sections)
		if err := applyFormProps(fd, r.FormProps, r.ParentID > 0, matches); err != nil {
			t.Fatal(err)
		}
		if err := applyRules(fd, r.Rules); err != nil {
			t.Fatal(err)
		}
		out = append(out, map[string]any{"formData": fd, "fields": matches})
	}
	b, _ := json.MarshalIndent(out, "", " ")
	b = normalizeGUIDs(b)
	if *updateFormkit {
		if err := os.WriteFile("testdata/formkit-formdata.golden.json", b, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile("testdata/formkit-formdata.golden.json")
	if err != nil {
		t.Fatal(err)
	}
	if string(want) != string(b) {
		t.Fatal("form_data differs from testdata/formkit-formdata.golden.json. If alpha_forms.go changed on purpose, run UPDATE_FORMKIT=1 go test -run TestFormkitParity, then check tests/formkit-parity.test.ts still passes.")
	}
}
