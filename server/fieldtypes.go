package main

// What the toolkit can write into each Apricot field type when it creates records.
// Value formats were verified on the live API (form 118 "Student Profile - Kunal", 2026-11-29)
// or seen on stored records. See docs/design/create-records.md, section 2.4.

import (
	"strconv"
	"strings"
)

// A field kind groups the field types that take the same kind of value.
const (
	kindText     = "text"     // 1 Text, 3 Append Only
	kindLongText = "longtext" // 4 Multi-Line
	kindName     = "name"     // 5 Name: _first, _middle, _last
	kindNumber   = "number"   // 2 Numeric, 14 Currency
	kindDate     = "date"     // 17 Date, 92 Dropdown Date: YYYY-MM-DD
	kindTime     = "time"     // 30 Time: HH:MM:SS. "2:30 PM" was stored as 02:30:00, so always send 24-hour time
	kindEmail    = "email"    // 11
	kindPhone    = "phone"    // 19: US phones are 10 digits, no +1 or extension
	kindURL      = "url"      // 7
	kindSSN      = "ssn"      // 16: 9 digits
	kindZip      = "zip"      // 9: ##### or #####-####
	kindState    = "state"    // 8: two-letter state, sometimes with options
	kindAddress  = "address"  // 6 Address (lines only), 69 Address Lookup (all parts)
	kindChoice   = "choice"   // 22 Dropdown, 24 Radio Button: exact option text
	kindMulti    = "multi"    // 23 Multi-Select, 26 Checkbox, 50 Dynamic Checkbox: option texts joined with |
	kindFile     = "file"     // 29 Attach Doc, 72 Image: uploaded after the record is created
)

// Why a field can't be filled by the toolkit. The page turns these into sentences.
const (
	notByApricot = "apricot"     // Apricot fills it in (system fields, calculations, record ID)
	notByAPI     = "api"         // The API can't fill it (multi-file, signature)
	notYet       = "unsupported" // The toolkit doesn't support it yet
	notLocked    = "locked"      // Locked on the form
	notHidden    = "hidden"      // Hidden on the form
	notInactive  = "inactive"
)

var fieldKinds = map[int]string{
	1: kindText, 3: kindText, 4: kindLongText, 5: kindName, 2: kindNumber, 14: kindNumber,
	17: kindDate, 92: kindDate, 30: kindTime, 11: kindEmail, 19: kindPhone, 7: kindURL,
	16: kindSSN, 9: kindZip, 8: kindState, 6: kindAddress, 69: kindAddress,
	22: kindChoice, 24: kindChoice, 23: kindMulti, 26: kindMulti, 50: kindMulti,
	29: kindFile, 72: kindFile,
}

// Filled in by Apricot itself: labels, system fields, calculations, record locks, auto populate,
// dynamic fields, and Assigned Programs (set with the record's programs instead).
var apricotFilled = map[int]bool{
	27: true, 28: true, 31: true, 32: true, 34: true, 35: true, 36: true, 39: true, 40: true,
	45: true, 46: true, 47: true, 48: true, 58: true, 63: true, 64: true, 70: true, 89: true, 91: true, 95: true,
}

// The API can't fill these.
var apiCantFill = map[int]bool{102: true, 61: true}

// Address parts per field type, in the order the page shows them.
var addressParts = map[int][]string{
	6:  {"line1", "line2"},
	69: {"line1", "line2", "city", "state", "zip", "county", "country"},
}

var nameParts = []string{"first", "middle", "last"}

// fieldKind returns the kind of value a field takes, or "" and the reason it can't be filled.
func fieldKind(f FieldInfo) (kind, reason string) {
	switch {
	case !f.Active:
		return "", notInactive
	case apricotFilled[f.TypeID]:
		return "", notByApricot
	case apiCantFill[f.TypeID]:
		return "", notByAPI
	}
	k, ok := fieldKinds[f.TypeID]
	if !ok {
		return "", notYet
	}
	// The API writes locked and hidden fields without complaint (verified), so the toolkit holds back.
	if f.Readonly {
		return "", notLocked
	}
	if f.Hidden {
		return "", notHidden
	}
	if k == kindState && len(f.Options) > 0 {
		return kindChoice, ""
	}
	return k, ""
}

// mustHaveValue: the toolkit insists on a value, because the API doesn't check every required field
// (a required Date was left empty and stored as 0000-00-00). Duplicate-check fields count as required.
func mustHaveValue(f FieldInfo) bool { return f.Required || f.DuplicateCheck }

// fieldKey is the attribute name for a field or one of its parts.
func fieldKey(id int, part string) string {
	if part == "" {
		return "field_" + strconv.Itoa(id)
	}
	return "field_" + strconv.Itoa(id) + "_" + part
}

// partsOf lists the parts a field is written as, or nil for single-value fields.
func partsOf(f FieldInfo) []string {
	switch fieldKinds[f.TypeID] {
	case kindName:
		return nameParts
	case kindAddress:
		return addressParts[f.TypeID]
	}
	return nil
}

func isPart(f FieldInfo, part string) bool {
	for _, p := range partsOf(f) {
		if p == part {
			return true
		}
	}
	return false
}

// requiredAddressParts reads require_line1, require_city, require_zip (verified as enforced on 69).
func requiredAddressParts(f FieldInfo) []string {
	var out []string
	for _, p := range partsOf(f) {
		if f.Props["require_"+p] == "1" {
			out = append(out, p)
		}
	}
	return out
}

func optionText(f FieldInfo, value string) (string, bool) {
	for _, o := range f.Options {
		if o.Value == value {
			return o.Value, true
		}
	}
	return "", false
}

// looseKey compares option texts and spreadsheet values without case, spaces or punctuation.
func looseKey(s string) string { return simplify(strings.TrimSpace(s)) }
