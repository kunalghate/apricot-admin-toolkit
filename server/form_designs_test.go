package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestFormDesigns(t *testing.T) {
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	resetDatabase()
	defer resetDatabase()
	if err := insertConnection(database(), storedConnection{Connection: Connection{ID: "c1", Name: "Sandbox", Environment: "sandbox", ClientIDHint: "x", CreatedAt: nowISO()}, ClientID: "x"}); err != nil {
		t.Fatal(err)
	}

	design := `{"name":"Intake","parentId":0,"sections":[{"id":"s1","name":"Main","rows":[[{"id":"a","guid":"g1"},{"id":"b"}],[{"id":"c"}]]},{"id":"s2","name":"More","rows":[]}]}`
	d, err := saveDesign("", "c1", json.RawMessage(design))
	if err != nil {
		t.Fatal(err)
	}
	if d.Name != "Intake" || d.FieldCount != 3 || d.ConnectionName != "Sandbox" || len(d.Made) != 0 {
		t.Fatalf("saved: %+v", d.FormDesignSummary)
	}

	// Changing it keeps the connection and the ID.
	d2, err := saveDesign(d.ID, "", json.RawMessage(strings.Replace(design, `"Intake"`, `"Intake form"`, 1)))
	if err != nil || d2.ID != d.ID || d2.Name != "Intake form" || d2.ConnectionID != "c1" {
		t.Fatalf("updated: %+v %v", d2, err)
	}
	if _, err := saveDesign("nope", "", json.RawMessage(design)); err == nil {
		t.Fatal("saving a deleted design should fail")
	}
	if _, err := saveDesign("", "c1", json.RawMessage(`[1]`)); err == nil {
		t.Fatal("a non-object design should fail")
	}

	// Created in Apricot: recorded once per form.
	for range 2 {
		if _, err := addMade(d.ID, "c1", 223, "fg"); err != nil {
			t.Fatal(err)
		}
	}
	got, _ := getDesign(d.ID)
	if len(got.Made) != 1 || got.Made[0].FormID != 223 || got.Made[0].ConnectionName != "Sandbox" || got.Made[0].Environment != "sandbox" {
		t.Fatalf("made: %+v", got.Made)
	}

	// A copy has a new ID and name, the same fields, and no forms of its own.
	cp, err := copyDesign(d.ID)
	if err != nil {
		t.Fatal(err)
	}
	if cp.ID == d.ID || cp.Name != "Copy of Intake form" || cp.FieldCount != 3 || len(cp.Made) != 0 || cp.ConnectionID != "c1" {
		t.Fatalf("copy: %+v", cp.FormDesignSummary)
	}
	var m map[string]any
	_ = json.Unmarshal(cp.Design, &m)
	if m["name"] != "Copy of Intake form" || len(m["sections"].([]any)) != 2 {
		t.Fatalf("copy design: %s", cp.Design)
	}

	list, err := listDesigns()
	if err != nil || len(list) != 2 || list[0].ID != cp.ID {
		t.Fatalf("list: %+v %v", list, err)
	}
	if len(list[1].Made) != 1 {
		t.Fatalf("list made: %+v", list[1])
	}

	// Deleting removes its forms list too.
	if err := deleteDesign(d.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := getDesign(d.ID); err == nil {
		t.Fatal("deleted design still there")
	}
	var n int
	_ = database().QueryRow("SELECT COUNT(*) FROM form_design_forms").Scan(&n)
	if n != 0 {
		t.Fatalf("%d made rows left", n)
	}
}
