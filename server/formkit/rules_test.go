package formkit

import (
	"strings"
	"testing"
)

func TestRuleKindProblems(t *testing.T) {
	panel := `<div class="field-properties" condition_type ="text"><input name="special_property_6_x"/></div>`
	if got := ConditionType(panel); got != "text" {
		t.Fatalf("ConditionType = %q", got)
	}
	if got := ConditionType("<div></div>"); got != "" {
		t.Fatalf("ConditionType without one = %q", got)
	}
	fd := map[string]any{
		"sections": []any{map[string]any{"fields": []any{map[string]any{"guid": "g1", "label": "Age"}, map[string]any{"guid": "g2", "label": "Notes"}}}},
		"rules": []map[string]any{{"name": "R", "rule_conditions": []map[string]any{
			{"field_guid": "g1", "comparison": "<"},
			{"field_guid": "g2", "comparison": "contains"},
		}}},
	}
	// Age reports "text" here: "<" isn't a text test. Notes is fine. An unknown kind is never refused.
	got := RuleKindProblems(fd, map[string]string{"g1": "text", "g2": "text"})
	if len(got) != 1 || !strings.Contains(got[0], `Rule "R": Apricot has no "<" test for Age (a field of kind text).`) {
		t.Fatalf("problems = %q", got)
	}
	if got := RuleKindProblems(fd, map[string]string{"g1": "number", "g2": ""}); len(got) != 0 {
		t.Fatalf("problems = %q", got)
	}
}
