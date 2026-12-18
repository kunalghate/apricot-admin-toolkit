package main

// The form_data builder lives in the formkit package, shared with the form builder skill's program
// (cmd/apricot-forms). These names keep the rest of the server as it was.

import (
	"errors"

	"github.com/kunalghate/apricot-admin-toolkit/server/formkit"
)

type (
	AlphaFormField     = formkit.FormField
	AlphaFieldSettings = formkit.FieldSettings
	AlphaSection       = formkit.Section
	AlphaFieldMatch    = formkit.FieldMatch
	AlphaRule          = formkit.Rule
)

const alphaMaxColumns = formkit.MaxColumns

var (
	alphaFieldTypes  = formkit.FieldTypes
	alphaOptionStyle = formkit.OptionStyle
	alphaHasOptions  = formkit.HasOptions
	alphaHoldsValue  = formkit.HoldsValue
	isFieldRef       = formkit.IsFieldRef
	guidRe           = formkit.GUIDRe
	tier2NoDuplicate = formkit.Tier2NoDuplicate
	applyProps       = formkit.ApplyProps
	fieldByGUID      = formkit.FieldByGUID
	textProps        = formkit.TextProps
	isOne            = formkit.IsOne
	buildFormData    = formkit.BuildFormData
	addedSectionIDs  = formkit.AddedSectionIDs
	conditionType    = formkit.ConditionType
	ruleKindProblems = formkit.RuleKindProblems
)

// as400: formkit's errors are about what was asked for, so the page gets them as 400s.
func as400(err error) error {
	var fe *formkit.Error
	if errors.As(err, &fe) {
		return httpErr(400, fe.Msg)
	}
	return err
}

func cleanSections(in []AlphaSection) ([]AlphaSection, error) {
	out, err := formkit.CleanSections(in)
	return out, as400(err)
}

func applyFormProps(fd map[string]any, props map[string]any, tier2 bool, fields []AlphaFieldMatch) error {
	return as400(formkit.ApplyFormProps(fd, props, tier2, fields))
}

func applyRules(fd map[string]any, rules []AlphaRule) error {
	return as400(formkit.ApplyRules(fd, rules))
}
