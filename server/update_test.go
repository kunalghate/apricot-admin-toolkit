package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func updateMapping(clearEmpty bool) LoadMapping {
	return LoadMapping{Mode: "update", RecordID: col(0), ClearEmpty: clearEmpty, Fields: []FieldMap{
		{FieldID: 1, Parts: map[string]int{"first": 1, "last": 2}},
		{FieldID: 3, Column: col(3), Separator: ","},
		{FieldID: 4, Column: col(4)},
	}}
}

func updateCSV(rows ...string) string {
	return "Record ID,First,Last,Sports,Notes\n" + strings.Join(rows, "\n") + "\n"
}

func person(first, last, sport, notes string) map[string]any {
	return map[string]any{"form_id": testForm, "field_1_first": first, "field_1_last": last, "field_2": "2010-01-01", "field_3": sport, "field_4": notes}
}

func TestUpdateChangesOnlyWhatDiffers(t *testing.T) {
	fake, c := setupLoadTest(t)
	fake.records[25001] = person("Jane", "Doe", "Football", "old note")
	fake.records[25002] = person("Sam", "Lee", "Soccer", "same")
	fake.records[25003] = map[string]any{"form_id": 777, "field_1_last": "Elsewhere"}
	fake.records[25004] = person("Ana", "Silva", "Soccer", "")
	fake.loseUpdate[25004] = true // the update is applied, but its answer is lost
	check := checkRows(t, c, updateCSV(
		"25001,Jane,Doe,\"football, soccer\",new note",
		"25002,Sam,Lee,Soccer,same",
		"25003,X,Y,Soccer,",
		"99999,No,One,Soccer,",
		"25004,Ana,Silva,Football,",
	), updateMapping(false))
	if check.Ready != 5 || check.NoDuplicateCheck {
		t.Fatalf("check %+v", check)
	}
	j := startLoad(t, c, check)
	j.start(0)
	s := waitForJob(t, j)
	if s.State != "done" || s.Counts["updated"] != 2 || s.Counts["unchanged"] != 1 || s.Counts["failed"] != 2 {
		t.Fatalf("state %s counts %v", s.State, s.Counts)
	}
	if fake.records[25001]["field_3"] != "Football|Soccer" || fake.records[25001]["field_4"] != "new note" || fake.records[25001]["field_2"] != "2010-01-01" {
		t.Errorf("25001: %v", fake.records[25001])
	}
	if !strings.Contains(resultOf(t, j, 2).Message, "another form") || !strings.Contains(resultOf(t, j, 3).Message, "no record") {
		t.Errorf("messages: %q / %q", resultOf(t, j, 2).Message, resultOf(t, j, 3).Message)
	}
	if r := resultOf(t, j, 4); r.Status != "updated" {
		t.Errorf("the lost answer should end as updated, got %+v", r)
	}
	// 25001 once, 25004 twice (the lost answer): 25002 has nothing to change and isn't sent.
	if fake.puts != 3 {
		t.Errorf("%d updates sent, want 3", fake.puts)
	}
	var buf bytes.Buffer
	if err := writeRestoreFile(&buf, j); err != nil {
		t.Fatal(err)
	}
	out := buf.String()
	if !strings.Contains(out, "Record ID,Name: first,Name: last,Sport,Notes") || !strings.Contains(out, "25001,Jane,Doe,Football,old note") ||
		!strings.Contains(out, "25004,Ana,Silva,Soccer,") || strings.Contains(out, "25002") || strings.Contains(out, "25003") {
		t.Errorf("restore file:\n%s", out)
	}
	buf.Reset()
	if err := writeLoadResults(&buf, j); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), ",25002,No change,") || !strings.Contains(buf.String(), ",25001,Updated,") || !strings.Contains(buf.String(), ",25003,Not updated,") {
		t.Errorf("results:\n%s", buf.String())
	}
}

func TestUpdateEmptyCells(t *testing.T) {
	fake, c := setupLoadTest(t)
	fake.records[25001] = person("Jane", "Doe", "Football", "a note")
	// Empty cells leave Apricot alone by default.
	j := startLoad(t, c, checkRows(t, c, updateCSV("25001,Jane,Doe,,"), updateMapping(false)))
	j.start(0)
	if s := waitForJob(t, j); s.Counts["unchanged"] != 1 || fake.records[25001]["field_4"] != "a note" {
		t.Fatalf("counts %v, record %v", s.Counts, fake.records[25001])
	}
	// With "clear empty cells": a field that isn't required is cleared; a required one can't be.
	check := checkRows(t, c, updateCSV("25001,Jane,Doe,Soccer,", "25001x,,,,", "25002,Jane,,Soccer,x", "25003,Ann,Lee,,x"), updateMapping(true))
	if check.Ready != 1 || check.WithProblems != 3 {
		t.Fatalf("check %+v", check)
	}
	_, problems, _ := checkProblems(check.ID, nil, 0, 10)
	msgs := ""
	for _, p := range problems {
		msgs += p.Message + " | "
	}
	for _, want := range []string{"Isn't a record ID", "last name is empty, and it's required", "Required in Apricot, so it can't be cleared"} {
		if !strings.Contains(msgs, want) {
			t.Errorf("want %q in %s", want, msgs)
		}
	}
	j = startLoad(t, c, check)
	j.start(0)
	waitForJob(t, j)
	if v, has := fake.records[25001]["field_4"]; !has || v != "" {
		t.Errorf("Notes should be cleared, got %#v", v)
	}
}

func TestUpdateRepeatedRecordIDs(t *testing.T) {
	_, c := setupLoadTest(t)
	check := checkRows(t, c, updateCSV("25001,Jane,Doe,Soccer,a", "25001,Jane,Doe,Football,b", "25002,,,,"), updateMapping(false))
	if check.Ready != 1 || check.Duplicates != 1 || check.WithProblems != 1 {
		t.Fatalf("check %+v", check)
	}
	if problems := checkMapping(testFields(), LoadMapping{Mode: "update"}, 3); len(problems) == 0 || problems[0].FieldID != recordIDField {
		t.Errorf("an update without a record ID column must be refused: %+v", problems)
	}
}

func TestSSNRules(t *testing.T) {
	for _, c := range []struct {
		in string
		ok bool
	}{{"123-45-6789", true}, {"987-65-4321", false}, {"000-12-3456", false}, {"666-12-3456", false}, {"123-00-4567", false}, {"123-45-0000", false}} {
		_, p := convertOne(t, FieldMap{FieldID: 9, Column: col(0)}, []string{c.in})
		if (len(p) == 0) != c.ok {
			t.Errorf("%s: problems %+v", c.in, p)
		}
	}
}

func TestCheckWithNoProblemsHasEmptyLists(t *testing.T) {
	_, c := setupLoadTest(t)
	check := checkRows(t, c, updateCSV("25001,Jane,Doe,Soccer,a"), updateMapping(false))
	b, _ := json.Marshal(check)
	if strings.Contains(string(b), "null") {
		t.Fatalf("the page reads these lists, so none may be null: %s", b)
	}
}
