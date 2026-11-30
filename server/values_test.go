package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Fields modelled on form 118 "Student Profile - Kunal", where the rules were verified.
func testFields() []FieldInfo {
	opts := func(vals ...string) []FieldOption {
		out := []FieldOption{}
		for i, v := range vals {
			out = append(out, FieldOption{ID: 100 + i, Value: v})
		}
		return out
	}
	return []FieldInfo{
		{ID: 1, Label: "Name", TypeID: 5, Required: true, DuplicateCheck: true, Active: true},
		{ID: 2, Label: "Date of Birth", TypeID: 17, Required: true, DuplicateCheck: true, Active: true, Props: map[string]string{"latest_allowed": "today"}},
		{ID: 3, Label: "Sport", TypeID: 23, Required: true, Active: true, Options: opts("Football", "Soccer", "Rowing", "$20,000 - $49,999")},
		{ID: 4, Label: "Language", TypeID: 22, Active: true, Options: opts("English", "Spanish"), Props: map[string]string{"allow_other": "1"}},
		{ID: 5, Label: "Radio", TypeID: 24, Active: true, Options: opts("Option 1", "Option 2")},
		{ID: 6, Label: "Phone", TypeID: 19, Active: true, Props: map[string]string{"phone_type": "US"}},
		{ID: 7, Label: "Address", TypeID: 69, Active: true, Props: map[string]string{"require_line1": "1", "require_city": "1", "require_zip": "1"}},
		{ID: 8, Label: "Time", TypeID: 30, Active: true},
		{ID: 9, Label: "SSN", TypeID: 16, Active: true, Secure: true},
		{ID: 10, Label: "Notes", TypeID: 1, Active: true, Props: map[string]string{"char_limit": "10"}},
		{ID: 11, Label: "Amount", TypeID: 14, Active: true, Props: map[string]string{"maximum_value": "500"}},
		{ID: 12, Label: "Student ID", TypeID: 91, Active: true, Readonly: true},
		{ID: 13, Label: "Release form", TypeID: 29, Active: true},
		{ID: 14, Label: "Email", TypeID: 11, Active: true},
		{ID: 15, Label: "Zip", TypeID: 9, Active: true},
	}
}

func col(n int) *int         { return &n }
func fixed(s string) *string { return &s }

var testToday = time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)

func convertOne(t *testing.T, fm FieldMap, row []string) (map[string]any, []ValueProblem) {
	t.Helper()
	m := LoadMapping{Fields: []FieldMap{fm}, EmptyValues: []string{"N/A", "NULL"}}
	return newConverter(testFields(), m, testToday).convertRow(row)
}

func TestConvertValues(t *testing.T) {
	cases := []struct {
		name  string
		fm    FieldMap
		cell  string
		key   string
		want  any
		issue string
	}{
		{"iso date", FieldMap{FieldID: 2, Column: col(0)}, "2010-03-04", "field_2", "2010-03-04", ""},
		{"us date", FieldMap{FieldID: 2, Column: col(0), DateOrder: "mdy"}, "03/04/2010", "field_2", "2010-03-04", ""},
		{"day-first date", FieldMap{FieldID: 2, Column: col(0), DateOrder: "dmy"}, "03/04/2010", "field_2", "2010-04-03", ""},
		{"unambiguous date", FieldMap{FieldID: 2, Column: col(0)}, "25/12/2010", "field_2", "2010-12-25", ""},
		{"ambiguous date", FieldMap{FieldID: 2, Column: col(0)}, "03/04/2010", "", nil, "month/day or day/month"},
		{"word date", FieldMap{FieldID: 2, Column: col(0)}, "4 Mar 2010", "field_2", "2010-03-04", ""},
		{"word date 2", FieldMap{FieldID: 2, Column: col(0)}, "March 4, 2010", "field_2", "2010-03-04", ""},
		{"excel serial", FieldMap{FieldID: 2, Column: col(0)}, "40241", "field_2", "2010-03-04", ""},
		{"30 February", FieldMap{FieldID: 2, Column: col(0)}, "2010-02-30", "", nil, "real date"},
		{"future date", FieldMap{FieldID: 2, Column: col(0)}, "2099-01-01", "", nil, "future"},
		{"not a date", FieldMap{FieldID: 2, Column: col(0)}, "yesterday", "", nil, "Isn't a date"},
		{"pm time", FieldMap{FieldID: 8, Column: col(0)}, "2:30 PM", "field_8", "14:30:00", ""},
		{"am noon", FieldMap{FieldID: 8, Column: col(0)}, "12:15am", "field_8", "00:15:00", ""},
		{"24h time", FieldMap{FieldID: 8, Column: col(0)}, "14:30", "field_8", "14:30:00", ""},
		{"excel time", FieldMap{FieldID: 8, Column: col(0)}, "0.604166667", "field_8", "14:30:00", ""},
		{"bad time", FieldMap{FieldID: 8, Column: col(0)}, "25:00", "", nil, "Isn't a time"},
		{"phone", FieldMap{FieldID: 6, Column: col(0)}, "(555) 123-4567", "field_6", "555-123-4567", ""},
		{"phone +1", FieldMap{FieldID: 6, Column: col(0)}, "+1 555 123 4567", "field_6", "555-123-4567", ""},
		{"phone ext", FieldMap{FieldID: 6, Column: col(0)}, "555-123-4567 x12", "", nil, "extension"},
		{"phone short", FieldMap{FieldID: 6, Column: col(0)}, "555123", "", nil, "10 digits"},
		{"ssn", FieldMap{FieldID: 9, Column: col(0)}, "123-45-6789", "field_9", "123456789", ""},
		{"ssn short", FieldMap{FieldID: 9, Column: col(0)}, "12345", "", nil, "9 digits"},
		{"text limit", FieldMap{FieldID: 10, Column: col(0)}, "far too long a note", "", nil, "10 characters"},
		{"currency", FieldMap{FieldID: 11, Column: col(0)}, "$1,23.50", "field_11", json.Number("123.5"), ""},
		{"negative", FieldMap{FieldID: 11, Column: col(0)}, "(12)", "field_11", json.Number("-12"), ""},
		{"over max", FieldMap{FieldID: 11, Column: col(0)}, "501", "", nil, "maximum of 500"},
		{"email", FieldMap{FieldID: 14, Column: col(0)}, "Jane.Doe@Example.com", "field_14", "Jane.Doe@Example.com", ""},
		{"bad email", FieldMap{FieldID: 14, Column: col(0)}, "not-an-email", "", nil, "email"},
		{"zip lost zero", FieldMap{FieldID: 15, Column: col(0)}, "2134", "field_15", "02134", ""},
		{"zip+4", FieldMap{FieldID: 15, Column: col(0)}, "787011234", "field_15", "78701-1234", ""},
		{"dropdown exact", FieldMap{FieldID: 4, Column: col(0)}, "Spanish", "field_4", "Spanish", ""},
		{"dropdown case", FieldMap{FieldID: 4, Column: col(0)}, "spanish", "field_4", "Spanish", ""},
		{"dropdown mapped", FieldMap{FieldID: 4, Column: col(0), Values: map[string]string{"es": "Spanish"}}, "ES", "field_4", "Spanish", ""},
		{"other answer kept", FieldMap{FieldID: 4, Column: col(0)}, "Klingon", "field_4", "Klingon", ""},
		{"radio unknown", FieldMap{FieldID: 5, Column: col(0)}, "Option 9", "", nil, "options"},
		{"radio", FieldMap{FieldID: 5, Column: col(0)}, "option 2", "field_5", "Option 2", ""},
		{"fixed value", FieldMap{FieldID: 5, Fixed: fixed("Option 1")}, "", "field_5", "Option 1", ""},
		{"empty token", FieldMap{FieldID: 4, Column: col(0)}, "N/A", "", nil, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			attrs, problems := convertOne(t, c.fm, []string{c.cell})
			if c.issue != "" {
				if len(problems) != 1 || !strings.Contains(problems[0].Message, c.issue) {
					t.Fatalf("want a problem with %q, got %+v (attrs %v)", c.issue, problems, attrs)
				}
				return
			}
			if len(problems) > 0 {
				t.Fatalf("unexpected problems %+v", problems)
			}
			if c.key == "" {
				if len(attrs) != 0 {
					t.Fatalf("want nothing, got %v", attrs)
				}
				return
			}
			if attrs[c.key] != c.want {
				t.Fatalf("%s = %#v, want %#v", c.key, attrs[c.key], c.want)
			}
		})
	}
}

func TestConvertNames(t *testing.T) {
	attrs, p := convertOne(t, FieldMap{FieldID: 1, Column: col(0), NameOrder: "last_first"}, []string{"Doe, Jane Q"})
	if len(p) > 0 || attrs["field_1_first"] != "Jane" || attrs["field_1_middle"] != "Q" || attrs["field_1_last"] != "Doe" {
		t.Fatalf("last_first: %v %v", attrs, p)
	}
	attrs, _ = convertOne(t, FieldMap{FieldID: 1, Column: col(0), NameOrder: "first_last"}, []string{"Jane Q Public Doe"})
	if attrs["field_1_first"] != "Jane" || attrs["field_1_middle"] != "Q Public" || attrs["field_1_last"] != "Doe" {
		t.Fatalf("first_last: %v", attrs)
	}
	// The API would take a last name alone on a required Name. The toolkit doesn't.
	_, p = convertOne(t, FieldMap{FieldID: 1, Parts: map[string]int{"first": 0, "last": 1}}, []string{"", "Doe"})
	if len(p) != 1 || p[0].Part != "first" {
		t.Fatalf("want a first-name problem, got %+v", p)
	}
}

func TestConvertRequiredDate(t *testing.T) {
	// The API stored a missing required date as 0000-00-00. The toolkit must catch it.
	_, p := convertOne(t, FieldMap{FieldID: 2, Column: col(0)}, []string{""})
	if len(p) != 1 || !strings.Contains(p[0].Message, "Required") {
		t.Fatalf("got %+v", p)
	}
}

func TestConvertMultipleAnswers(t *testing.T) {
	// Comma-separated, with an option that itself contains a comma, a duplicate and different case.
	attrs, p := convertOne(t, FieldMap{FieldID: 3, Column: col(0), Separator: ","}, []string{"rowing, $20,000 - $49,999, Football, football"})
	if len(p) > 0 {
		t.Fatalf("problems %+v", p)
	}
	if got := attrs["field_3"]; got != "Football|Rowing|$20,000 - $49,999" {
		t.Fatalf("got %q", got)
	}
	_, p = convertOne(t, FieldMap{FieldID: 3, Column: col(0), Separator: ";"}, []string{"Football; Chess"})
	if len(p) != 1 || p[0].Value != "Chess" {
		t.Fatalf("want a problem for Chess, got %+v", p)
	}
	// One yes/no column per option.
	attrs, p = convertOne(t, FieldMap{FieldID: 3, OptionColumns: map[string]int{"Football": 0, "Soccer": 1, "Rowing": 2}}, []string{"Yes", "", "X"})
	if len(p) > 0 || attrs["field_3"] != "Football|Rowing" {
		t.Fatalf("option columns: %v %+v", attrs, p)
	}
	_, p = convertOne(t, FieldMap{FieldID: 3, OptionColumns: map[string]int{"Football": 0}}, []string{"maybe"})
	if len(p) != 2 { // "maybe" isn't yes/no, and the field is required but ends up empty
		t.Fatalf("want 2 problems, got %+v", p)
	}
}

func TestConvertAddress(t *testing.T) {
	attrs, p := convertOne(t, FieldMap{FieldID: 7, Parts: map[string]int{"line1": 0, "city": 1, "state": 2, "zip": 3}}, []string{"1 Main St", "Austin", "tx", "78701"})
	if len(p) > 0 || attrs["field_7_state"] != "TX" || attrs["field_7_zip"] != "78701" {
		t.Fatalf("%v %+v", attrs, p)
	}
	_, p = convertOne(t, FieldMap{FieldID: 7, Parts: map[string]int{"line1": 0, "city": 1, "zip": 2}}, []string{"1 Main St", "", "78701"})
	if len(p) != 1 || p[0].Part != "city" {
		t.Fatalf("want a city problem, got %+v", p)
	}
	// An address with nothing in it is fine when the field isn't required.
	attrs, p = convertOne(t, FieldMap{FieldID: 7, Parts: map[string]int{"line1": 0}}, []string{""})
	if len(p) > 0 || len(attrs) > 0 {
		t.Fatalf("%v %+v", attrs, p)
	}
}

func TestCheckMapping(t *testing.T) {
	fields := testFields()
	problems := checkMapping(fields, LoadMapping{Fields: []FieldMap{
		{FieldID: 12, Column: col(0)}, // locked, dynamic
		{FieldID: 4, Column: col(9)},  // no such column
		{FieldID: 5, Column: col(0), Values: map[string]string{"a": "Option 3"}}, // not an option, no Other
		{FieldID: 3, Column: col(1)}, // multi without a separator
	}}, 3)
	want := map[int]string{12: "can't fill", 4: "column 10", 5: "Option 3", 3: "separates", 1: "required", 2: "required"}
	for id, text := range want {
		found := false
		for _, p := range problems {
			if p.FieldID == id && strings.Contains(p.Message, text) {
				found = true
			}
		}
		if !found {
			t.Errorf("field %d: want a problem with %q, got %+v", id, text, problems)
		}
	}
	// Allowed "Other": any text is fine.
	if p := checkMapping(fields, LoadMapping{Fields: []FieldMap{{FieldID: 4, Column: col(0), Values: map[string]string{"x": "Klingon"}}, {FieldID: 1, Parts: map[string]int{"first": 0, "last": 0}}, {FieldID: 2, Column: col(0)}, {FieldID: 3, Column: col(0), Separator: ","}}}, 1); len(p) != 0 {
		t.Errorf("want no problems, got %+v", p)
	}
}

func TestFieldKind(t *testing.T) {
	for _, c := range []struct {
		f      FieldInfo
		kind   string
		reason string
	}{
		{FieldInfo{TypeID: 91, Active: true}, "", notByApricot},
		{FieldInfo{TypeID: 102, Active: true}, "", notByAPI},
		{FieldInfo{TypeID: 1, Active: true, Readonly: true}, "", notLocked},
		{FieldInfo{TypeID: 1, Active: true, Hidden: true}, "", notHidden},
		{FieldInfo{TypeID: 1, Active: false}, "", notInactive},
		{FieldInfo{TypeID: 62, Active: true}, "", notYet},
		{FieldInfo{TypeID: 8, Active: true, Options: []FieldOption{{1, "TX"}}}, kindChoice, ""},
		{FieldInfo{TypeID: 26, Active: true}, kindMulti, ""},
	} {
		if k, r := fieldKind(c.f); k != c.kind || r != c.reason {
			t.Errorf("type %d: got (%q, %q), want (%q, %q)", c.f.TypeID, k, r, c.kind, c.reason)
		}
	}
}
