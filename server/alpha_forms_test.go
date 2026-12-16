package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// A stand-in for both the public API (forms, fields) and the Form Designer's web endpoints.
type fakeDesigner struct {
	mu        sync.Mutex
	calls     []string
	published map[string]any // the form_data of the publish call
	guids     []string
	// tier2Path: the address that opens a Tier 2 draft (draft 225, under the parent in the path).
	// Empty: every address opens a Tier 1 draft. The published form's parent is the draft's.
	tier2Path   string
	draftParent string
	pubParent   string
}

func (f *fakeDesigner) handler(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	p := r.URL.Path
	f.calls = append(f.calls, r.Method+" "+p)
	reply := func(v any) { w.Header().Set("Content-Type", "application/json"); _ = json.NewEncoder(w).Encode(v) }
	designerCall := strings.HasPrefix(p, "/formdesign/")
	if designerCall && r.Header.Get("Cookie") != "sess=abc" {
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}
	if designerCall && r.Method == "POST" && r.Header.Get("X-CSRF-Token") != "tok123" {
		w.WriteHeader(403)
		return
	}
	switch {
	case p == "/v1/oauth/token":
		reply(map[string]any{"access_token": "t", "expires_in": 3600})
	case p == "/v1/apricot/forms":
		data := []any{
			map[string]any{"id": "7", "attributes": map[string]any{"name": "Parent", "sort_order": 9, "guid": "parent-guid", "parent_id": 0}},
			map[string]any{"id": "8", "attributes": map[string]any{"name": "Child", "sort_order": 1, "guid": "child-guid", "parent_id": 7}},
			map[string]any{"id": "84", "attributes": map[string]any{"name": "Old form", "sort_order": 2, "guid": nil, "parent_id": 0}},
		}
		if f.published != nil {
			parent, _ := strconv.Atoi(f.pubParent)
			data = append(data, map[string]any{"id": "121", "attributes": map[string]any{"name": f.published["name"], "sort_order": 10, "guid": f.published["guid"], "parent_id": parent}})
		}
		reply(map[string]any{"data": data, "meta": map[string]any{"total-pages": 1}})
	case p == "/v1/apricot/forms/121/fields":
		var data []any
		for i, g := range f.guids {
			data = append(data, map[string]any{"id": 2496 + i, "attributes": map[string]any{"guid": g}})
		}
		reply(map[string]any{"data": data, "meta": map[string]any{"total-pages": 1}})
	case f.tier2Path != "" && p == f.tier2Path:
		f.draftParent = strings.TrimPrefix(regexp.MustCompile(`parent_id/\d+`).FindString(p), "parent_id/")
		http.Redirect(w, r, "/formdesign/index/state_id/225", http.StatusFound)
	case strings.HasPrefix(p, "/formdesign/new/"):
		http.Redirect(w, r, "/formdesign/index/state_id/224", http.StatusFound)
	case p == "/formdesign/index/state_id/224":
		_, _ = w.Write([]byte(`<html><head><meta name="csrf-token" content="tok123"></head><input type="hidden" id="parent_id" name="parent_id" value="0"/><input type="hidden" id="tier2" name="tier2" value=""/><input type="hidden" id="form_sort_order" value="45"/></html>`))
	case p == "/formdesign/index/state_id/225":
		_, _ = w.Write([]byte(`<html><head><meta name="csrf-token" content="tok123"></head><input type="hidden" id="parent_id" name="parent_id" value="` + f.draftParent + `"/><input type="hidden" id="tier2" name="tier2" value="1"/><input type="hidden" id="form_sort_order" value ="3"/></html>`))
	case strings.HasPrefix(p, "/formdesign/getqueries/form_id/"):
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		if strings.HasSuffix(p, "/4") {
			_, _ = w.Write([]byte(`<option value="">-- Please Select --</option><option value="7">Active staff</option><option value="9">Case &amp; managers</option>`))
		}
	case p == "/formdesign/addsection":
		_ = r.ParseForm()
		if (r.PostForm.Get("state_id") != "224" && r.PostForm.Get("state_id") != "225") || r.PostForm.Get("section_id") != "3" {
			// A new draft has sections 1 and 2 (System Fields): the second section is 3, as in the designer.
			w.WriteHeader(400)
			return
		}
		_, _ = w.Write([]byte(`<section id="section_3"></section>`))
	case strings.HasPrefix(p, "/formdesign/addfield/"):
		// A properties panel: a few kinds of inputs, plus the parts of an Address field.
		panel := `<div id="field_x_wrapper"><input type="checkbox" name="special_property" property="secure_field" />
			<input type="text" name="special_property" property="hint" value="Say &quot;hi&quot;" />
			<select name="special_property" property="field-width"><option value="">Auto</option><option value="50" selected>Half</option></select>
			<input type="radio" name="special_property" property="layout" value="v" /><input type="radio" name="special_property" property="layout" value="h" checked />
			<textarea name="special_property" property="restricted_description">a &amp; b</textarea>
			<input type="text" name="field_option" value="" /><input type="button" name="special_property" property="nope" />`
		if strings.Contains(p, "/field_type/49/") || strings.Contains(p, "/field_type/50/") {
			panel += `<select name="special_property" property="link_to"><option value="">-- Please Select --</option><option value="4">Users</option><option value="5">Programs</option></select>`
		}
		if strings.Contains(p, "/field_type/69/") {
			panel += `<input type="checkbox" name="special_property" property="require_line1" /><input type="checkbox" name="special_property" property="require_line2" checked /><input type="checkbox" name="special_property" property="require_country" />`
		}
		_, _ = w.Write([]byte(panel + `</div>`))
	case strings.HasPrefix(p, "/formdesign/save/type/"):
		_ = r.ParseForm()
		var fd map[string]any
		if err := json.Unmarshal([]byte(r.PostForm.Get("form_data")), &fd); err != nil {
			w.WriteHeader(400)
			return
		}
		if strings.Contains(p, "/type/publish/") {
			f.published = fd
			f.pubParent = "0"
			if strings.Contains(p, "/state_id/225/") {
				f.pubParent = f.draftParent
			}
			for _, s := range fd["sections"].([]any) {
				for _, x := range s.(map[string]any)["fields"].([]any) {
					f.guids = append(f.guids, x.(map[string]any)["guid"].(string))
				}
			}
		}
		reply(map[string]any{"status": "Success", "response": "224", "debug": ""})
	default:
		w.WriteHeader(404)
	}
}

func setupDesigner(t *testing.T) (*fakeDesigner, *ApricotClient, string) {
	t.Helper()
	f := &fakeDesigner{}
	srv := httptest.NewServer(http.HandlerFunc(f.handler))
	t.Cleanup(srv.Close)
	t.Setenv("APRICOT_API_BASE", srv.URL)
	old := designerBaseOK
	designerBaseOK = func(*url.URL) bool { return true }
	t.Cleanup(func() { designerBaseOK = old })
	return f, newApricotClient("alpha-"+t.Name(), "id", "secret"), srv.URL
}

func TestAlphaCreateFormRunsTheDesignerCalls(t *testing.T) {
	f, c, base := setupDesigner(t)
	res, err := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "Cookie: sess=abc", Name: "Intake", Publish: true,
		Sections: []AlphaSection{{Name: "Client", Fields: []AlphaFormField{{Label: "Client name", Required: true, Duplicate: true}, {Label: " "}}},
			{Name: "", Fields: []AlphaFormField{{Label: "Notes", Type: 4}}}}})
	if err != nil || res.Error != "" {
		t.Fatalf("err %v, result error %q, steps %+v", err, res.Error, res.Steps)
	}
	if res.StateID != "224" || res.FormID != 121 || !res.Published {
		t.Fatalf("result: %+v", res)
	}
	if len(res.Fields) != 2 || res.Fields[0].ID == 0 || res.Fields[1].ID == 0 {
		t.Fatalf("fields not found by GUID: %+v", res.Fields)
	}
	fd := f.published
	if fd["state_id"] != "224" || fd["name"] != "Intake" || fd["sort_order"] != "10" || fd["id"] != "" || fd["parent_id"] != "0" {
		t.Fatalf("form_data top: %v %v %v", fd["state_id"], fd["name"], fd["sort_order"])
	}
	secs := fd["sections"].([]any)
	if len(secs) != 3 || secs[0].(map[string]any)["name"] != "Client" || secs[1].(map[string]any)["name"] != "Main" || secs[2].(map[string]any)["name"] != "System Fields" {
		t.Fatalf("sections: %v", secs)
	}
	main := secs[0].(map[string]any)["fields"].([]any)
	notes := secs[1].(map[string]any)["fields"].([]any)[0].(map[string]any)
	sys := secs[2].(map[string]any)["fields"].([]any)
	first := main[0].(map[string]any)
	if len(main) != 1 || len(sys) != 6 || first["is_required"] != float64(1) || first["is_duplicate"] != float64(1) || first["index_id"] != "6" || first["section_id"] != "1" {
		t.Fatalf("first section: %d fields, first %v", len(main), first)
	}
	if notes["index_id"] != "7" || notes["section_id"] != "3" || notes["field_type_id"] != "4" || sys[0].(map[string]any)["section_id"] != "2" {
		t.Fatalf("second section's field: %v", notes)
	}
	// Properties come from the panel addfield returned, read like the designer's JavaScript.
	props := map[string]any{}
	for _, p := range first["special_properties"].([]any) {
		pm := p.(map[string]any)
		props[pm["type"].(string)] = pm["value"]
		if pm["field_id"] != "6" {
			t.Fatalf("property field_id: %v", pm)
		}
	}
	if props["secure_field"] != float64(0) || props["hint"] != `Say "hi"` || props["field-width"] != "50" || props["layout"] != "h" || props["restricted_description"] != "a & b" || props["nope"] != nil || len(props) != 5 {
		t.Fatalf("properties: %v", props)
	}
	if fd["record_name_field_guid"] != sys[0].(map[string]any)["guid"] {
		t.Fatal("record_name_field_guid should be the Record ID field's GUID")
	}
	want := []string{"GET /formdesign/new/state_id/new", "GET /formdesign/index/state_id/224", "POST /formdesign/addsection", "POST /formdesign/addfield/field_type/1/field_id/6/tier2/", "POST /formdesign/addfield/field_type/4/field_id/7/tier2/",
		"POST /formdesign/save/type/save/state_id/224/parent_id/0/modify_template/false", "POST /formdesign/save/type/publish/state_id/224/parent_id/0/modify_template/false"}
	var got []string
	for _, c := range f.calls {
		if strings.HasPrefix(c, "GET /formdesign") || strings.HasPrefix(c, "POST /formdesign") {
			got = append(got, c)
		}
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("designer calls:\n%s", strings.Join(got, "\n"))
	}
	for _, s := range res.Steps {
		if strings.Contains(s.Detail, "tok123") {
			t.Fatal("a step shows the CSRF token")
		}
	}
}

func TestAlphaMinimalSkipsTheExtraCalls(t *testing.T) {
	f, c, base := setupDesigner(t)
	res, _ := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "sess=abc", Name: "X", Publish: true, Minimal: true, Sections: []AlphaSection{{Fields: []AlphaFormField{{Label: "A"}}}}})
	if res.Error != "" || res.FormID != 121 {
		t.Fatalf("%+v", res)
	}
	for _, call := range f.calls {
		if strings.Contains(call, "addfield") || strings.Contains(call, "/type/save/") {
			t.Fatalf("minimal made %s", call)
		}
	}
}

func TestAlphaSignedOutCookie(t *testing.T) {
	_, c, base := setupDesigner(t)
	res, err := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "sess=old", Name: "X", Publish: true, Sections: []AlphaSection{{Fields: []AlphaFormField{{Label: "A"}}}}})
	if err != nil || !strings.Contains(res.Error, "isn't signed in") || res.StateID != "" {
		t.Fatalf("err %v, result %+v", err, res)
	}
}

func TestAlphaRefusesOtherHosts(t *testing.T) {
	for _, b := range []string{"http://apricot.socialsolutions.com", "https://evil.example.com", "https://socialsolutions.com.evil.io"} {
		if _, err := validDesignerBase(b); err == nil {
			t.Errorf("%s was allowed", b)
		}
	}
	if got, err := validDesignerBase(""); err != nil || got != "https://apricot.socialsolutions.com" {
		t.Errorf("default: %q %v", got, err)
	}
}

func TestAlphaChoicesAndAddressParts(t *testing.T) {
	f, c, base := setupDesigner(t)
	res, _ := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "sess=abc", Name: "X", Publish: true, Sections: []AlphaSection{{Name: "Main", Fields: []AlphaFormField{
		{Label: "Status", Type: 22, Options: []string{"Active", " ", "On|Hold"}, Required: true},
		{Label: "Home", Type: 69, Required: true},
		{Label: "Intro", Type: 27, Required: true, Duplicate: true},
	}}}})
	if res.Error != "" {
		t.Fatalf("%+v", res)
	}
	main := f.published["sections"].([]any)[0].(map[string]any)["fields"].([]any)
	status, home, intro := main[0].(map[string]any), main[1].(map[string]any), main[2].(map[string]any)
	opts := status["field_options"].([]any)
	if len(opts) != 2 || opts[0].(map[string]any)["value"] != "Active" || opts[1].(map[string]any)["value"] != "On Hold" || opts[1].(map[string]any)["field_id"] != "6" || opts[1].(map[string]any)["sort_order"] != float64(1) {
		t.Fatalf("options: %v", opts)
	}
	parts := map[string]any{}
	for _, p := range home["special_properties"].([]any) {
		pm := p.(map[string]any)
		parts[pm["type"].(string)] = pm["value"]
	}
	if parts["require_line1"] != float64(1) || parts["require_line2"] != float64(0) || parts["require_country"] != float64(0) {
		t.Fatalf("address parts: %v", parts)
	}
	if intro["is_required"] != float64(0) || intro["is_duplicate"] != float64(0) || intro["is_searchable"] != float64(0) {
		t.Fatalf("a label can't be required: %v", intro)
	}
	if _, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: []AlphaFormField{{Label: "Pick", Type: 24}}}}}); err == nil {
		t.Fatal("a radio button with no options was allowed")
	}
	if _, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: []AlphaFormField{{Label: "Grid", Type: 63}}}}}); err == nil {
		t.Fatal("a field type that isn't offered was allowed")
	}
}

func TestAlphaFieldsSideBySide(t *testing.T) {
	_, c, _ := setupDesigner(t)
	def, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Name: "Main", Fields: []AlphaFormField{
		{Label: "Last", Row: 4, Col: 7}, {Label: "First", Row: 4, Col: 2}, {Label: "Notes", Row: 9}, {Label: "Top", Row: 1},
	}}}})
	if err != nil {
		t.Fatal(err)
	}
	got := []string{}
	for _, f := range def.FormData["sections"].([]any)[0].(map[string]any)["fields"].([]any) {
		fm := f.(map[string]any)
		got = append(got, fmt.Sprintf("%s=%s/%s", fm["label"], fm["sort_order"], fm["index_id"]))
	}
	// Gaps closed, in reading order, and the designer's index follows the same order.
	if strings.Join(got, " ") != "Top=0.00/6 First=1.00/7 Last=1.01/8 Notes=2.00/9" {
		t.Fatalf("positions: %v", got)
	}
	row := []AlphaFormField{}
	for i := 0; i < 10; i++ {
		row = append(row, AlphaFormField{Label: fmt.Sprint(i), Col: i})
	}
	if _, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: row}}}); err == nil {
		t.Fatal("10 fields in one row were allowed")
	}
}

func TestAlphaAddressPartsSettingsAndOverrides(t *testing.T) {
	panel := `<input type="checkbox" name="special_property" property="show_line1" checked /><input type="checkbox" name="special_property" property="show_line2" checked />
		<input type="checkbox" name="special_property" property="show_city" /><input type="checkbox" name="special_property" property="show_country" />
		<input type="checkbox" name="special_property" property="require_county" /><input type="checkbox" name="special_property" property="show_county" />
		<input type="text" name="special_property" property="hint" value="" />`
	props := applyProps(specialProps(panel, 7), AlphaFieldMatch{Type: 69, Index: 7, Props: map[string]any{"hint": "Home", "require_county": 1, "new_one": "x"}})
	got := map[string]any{}
	for _, p := range props {
		got[p["type"].(string)] = p["value"]
	}
	// The panel's defaults stand (no invented ones), a required county is shown, chosen settings win.
	if got["show_city"] != 0 || got["show_line1"] != 1 || got["show_country"] != 0 || got["show_county"] != 1 || got["hint"] != "Home" || got["new_one"] != "x" {
		t.Fatalf("props: %v", got)
	}

	_, c, _ := setupDesigner(t)
	def, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: []AlphaFormField{
		{Label: "A", Settings: &AlphaFieldSettings{Searchable: false, QuickView: true, Hidden: true, ReadOnly: true, ClearOnCopy: true, Restricted: true, Tooltip: "tip", ReferenceTag: "ref", ExternalID: "ext"}},
		{Label: "B", Type: 27, Settings: &AlphaFieldSettings{Searchable: true, QuickView: true}},
	}}}})
	if err != nil {
		t.Fatal(err)
	}
	fs := def.FormData["sections"].([]any)[0].(map[string]any)["fields"].([]any)
	a, b := fs[0].(map[string]any), fs[1].(map[string]any)
	if a["is_searchable"] != 0 || a["is_quick_view"] != 1 || a["is_hidden"] != 1 || a["is_readonly"] != 1 || a["is_clear_on_copy"] != 1 || a["is_restricted"] != 1 || a["tooltip"] != "tip" || a["reference_tag"] != "ref" || a["external_id"] != "ext" {
		t.Fatalf("settings: %v", a)
	}
	if b["is_searchable"] != 0 || b["is_quick_view"] != 0 {
		t.Fatalf("a label can't be searched or in Quick View: %v", b)
	}
}

func TestAlphaPropertyDefs(t *testing.T) {
	panel := `<label for="f_secure">Secure field</label><input id="f_secure" type="checkbox" name="special_property" property="secure_field" checked />
		<label for="f_hint">Hint &amp; help</label><input id="f_hint" type="text" name="special_property" property="hint" value="x" />
		<input type="number" name="special_property" property="char_limit" value="" />
		<label for="r1">Down</label><input id="r1" type="radio" name="special_property" property="layout" value="v" />
		<label for="r2">Across</label><input id="r2" type="radio" name="special_property" property="layout" value="h" checked />
		<select name="special_property" property="field-width" title="Width"><option value="">Auto</option><option value="50" selected>Half</option></select>
		<input type="hidden" name="special_property" property="input_dictionary" value="{}" />`
	defs := propertyDefs(panel)
	by := map[string]AlphaPropDef{}
	for _, d := range defs {
		by[d.Property] = d
	}
	if len(defs) != 6 || by["secure_field"].Label != "Secure field" || by["secure_field"].Default != 1 || by["hint"].Label != "Hint & help" || by["char_limit"].Kind != "number" || by["char_limit"].Label != "char limit" {
		t.Fatalf("defs: %+v", defs)
	}
	if l := by["layout"]; l.Kind != "radio" || len(l.Choices) != 2 || l.Default != "h" || l.Choices[1].Label != "Across" {
		t.Fatalf("radio: %+v", l)
	}
	if w := by["field-width"]; w.Kind != "select" || w.Label != "Width" || w.Default != "50" || len(w.Choices) != 2 || w.Choices[1].Label != "Half" {
		t.Fatalf("select: %+v", w)
	}
	if by["input_dictionary"].Kind != "hidden" {
		t.Fatal("hidden settings are kept, as hidden")
	}
}

func TestAlphaLearnCatalogMakesNoForm(t *testing.T) {
	f, _, base := setupDesigner(t)
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	c, _, err := learnCatalog(base, "sess=abc")
	if err != nil || len(c.Types) != len(alphaFieldTypes) || len(c.Types[6]) == 0 {
		t.Fatalf("err %v, types %d", err, len(c.Types))
	}
	for _, call := range f.calls {
		if strings.Contains(call, "/save/") {
			t.Fatalf("learning saved something: %s", call)
		}
	}
	if saved, err := loadCatalog(); err != nil || saved == nil || len(saved.Types) != len(alphaFieldTypes) {
		t.Fatalf("not saved: %v", err)
	}
}

// Shaped like the real Text panel (captured 2026-11-30): labels written beside their input, a heading
// for the restricted description, a wrapping label for a checkbox, and longer setting names.
func TestAlphaRealPanelShape(t *testing.T) {
	panel := `<div id="f6_rd_wrapper"><h3 for="field_6_restricted_description">Restricted Description</h3>
		<input id="field_6_restricted_description" type="text" name="special_property" property="restricted_description" value="" /></div>
		<label><input id="field_6_secure_field" type="checkbox" name="special_property" property="secure_field" /> Secure Field (role permissions required)</label>
		<div class="third"> <label>Field Width</label> <input type="text" name="special_property" property="field-width" value="" /> </div>
		<div class="third"> <label>Character Limit</label> <input type="number" name="special_property" property="char_limit" value="" min="1"/> </div>
		<div class="third"> <label>Repeated</label> <input type="checkbox" name="special_property" property="secure_field" checked /> </div>
		<div id="field_6_required_sub_fields_wrapper"><label for="field_6_show_city">City</label>
		<input id="field_6_show_city" type="checkbox" name="special_property_sub" property="show_city" checked /></div>`
	by := map[string]AlphaPropDef{}
	n := 0
	for _, d := range propertyDefs(panel) {
		by[d.Property] = d
		n++
	}
	if n != 5 {
		t.Fatalf("want 5 settings (one secure_field), got %d: %+v", n, by)
	}
	want := map[string]string{"restricted_description": "Restricted Description", "secure_field": "Secure Field (role permissions required)", "field-width": "Field Width", "char_limit": "Character Limit", "show_city": "City"}
	for p, l := range want {
		if by[p].Label != l {
			t.Errorf("%s: label %q, want %q", p, by[p].Label, l)
		}
	}
	if by["secure_field"].Default != 0 {
		t.Error("the first secure_field stands")
	}
	// Creating reads the longer name too, so the Address parts are sent.
	got := map[string]any{}
	for _, p := range specialProps(panel, 6) {
		got[p["type"].(string)] = p["value"]
	}
	if got["show_city"] != 1 {
		t.Fatalf("show_city wasn't read: %v", got)
	}
}

func TestAlphaOptionStylesGUIDsAndReferences(t *testing.T) {
	_, c, _ := setupDesigner(t)
	g1, g2 := "11111111-2222-4333-8444-555555555555", "66666666-7777-4888-9999-aaaaaaaaaaaa"
	def, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Name: "Main", Fields: []AlphaFormField{
		{Label: "Score A", Type: 2, GUID: g1},
		{Label: "Score B", Type: 2, GUID: g2, Row: 0, Col: 1},
		{Label: "Total", Type: 45, Row: 1, Props: map[string]any{"calc_field_0": g1, "calc_field_1": g2}},
		{Label: "Mood", Type: 62, Row: 2, Options: []string{"Low|1", " | ", "High|5"}},
		{Label: "Goal", Type: 31, Row: 3, Options: []string{"On track", "", "Fall|en"}},
		{Label: "<p>Read <b>this</b></p>", Type: 28, Row: 4, Required: true},
	}}}})
	if err != nil {
		t.Fatal(err)
	}
	fields := def.FormData["sections"].([]any)[0].(map[string]any)["fields"].([]any)
	byLabel := map[string]map[string]any{}
	for _, f := range fields {
		byLabel[f.(map[string]any)["label"].(string)] = f.(map[string]any)
	}
	if byLabel["Score A"]["guid"] != g1 || byLabel["Score B"]["guid"] != g2 {
		t.Fatal("the page's GUIDs are kept")
	}
	total := map[string]any{}
	for _, p := range byLabel["Total"]["special_properties"].([]map[string]any) {
		total[p["type"].(string)] = p["value"]
	}
	if total["calc_field_0"] != g1 || total["calc_field_1"] != g2 {
		t.Fatalf("calculation inputs: %v", total)
	}
	opt := func(label string) []string {
		var out []string
		for _, o := range byLabel[label]["field_options"].([]any) {
			out = append(out, o.(map[string]any)["value"].(string))
		}
		return out
	}
	if got := strings.Join(opt("Mood"), ","); got != "Low|1,High|5" {
		t.Fatalf("paired options: %s", got)
	}
	if got := opt("Goal"); len(got) != 10 || got[0] != "On track|10" || got[1] != "|9" || got[2] != "Fall en|8" || got[9] != "|1" {
		t.Fatalf("milestones: %v", got)
	}
	if byLabel["<p>Read <b>this</b></p>"]["is_required"] != 0 {
		t.Fatal("a label can't be required")
	}

	// A reference to a field that isn't on the form, a pair without a value, a repeated GUID.
	bad := []AlphaFormField{{Label: "Total", Type: 45, Props: map[string]any{"calc_field_0": "99999999-2222-4333-8444-555555555555"}}}
	if _, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: bad}}}); err == nil || !strings.Contains(err.Error(), "isn't on the form") {
		t.Fatalf("dangling reference: %v", err)
	}
	if _, err := alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: []AlphaFormField{{Label: "M", Type: 76, Options: []string{"Yes|"}}}}}}); err == nil {
		t.Fatal("a masked option without a value was allowed")
	}
	def, _ = alphaDefinition(c, AlphaFormRequest{Name: "X", Sections: []AlphaSection{{Fields: []AlphaFormField{{Label: "A", GUID: g1}, {Label: "B", GUID: g1, Row: 1}}}}})
	fs := def.FormData["sections"].([]any)[0].(map[string]any)["fields"].([]any)
	if fs[0].(map[string]any)["guid"] == fs[1].(map[string]any)["guid"] {
		t.Fatal("two fields got the same GUID")
	}
}

// One field of every offered type goes through the whole send: added, saved and published.
func TestAlphaEveryTypeGoesThrough(t *testing.T) {
	f, c, base := setupDesigner(t)
	types := []int{}
	for id := range alphaFieldTypes {
		types = append(types, id)
	}
	sort.Ints(types)
	fields := []AlphaFormField{}
	guids := map[int]string{}
	for i, id := range types {
		g := fmt.Sprintf("00000000-0000-4000-8000-%012d", i+1)
		guids[id] = g
		ff := AlphaFormField{Label: alphaFieldTypes[id], Type: id, Row: i, GUID: g}
		switch alphaOptionStyle(id) {
		case "plain":
			ff.Options = []string{"A", "B"}
		case "paired":
			ff.Options = []string{"A|1", "B|2"}
		case "milestones":
			ff.Options = []string{"Top"}
		}
		fields = append(fields, ff)
	}
	for i := range fields {
		switch fields[i].Type {
		case 45, 46, 47, 48:
			fields[i].Props = map[string]any{"calc_field_0": guids[2], "calc_field_1": guids[13]}
		case 56, 57:
			fields[i].Props = map[string]any{"calc_field_date": guids[17], "calc_field_span": guids[2]}
		case 58:
			fields[i].Props = map[string]any{"calc_field_0": guids[17], "calc_field_1": guids[92]}
		case 93:
			fields[i].Props = map[string]any{"calc_field_0": guids[30], "calc_field_1": guids[30]}
		case 68:
			fields[i].Props = map[string]any{"calc_field": guids[2]}
		case 64:
			fields[i].Props = map[string]any{"linking_field_guid": guids[38], "linked_field_guid": "x", "linked_field_id": 1, "linked_field_type_id": 1}
		case 38:
			fields[i].Props = map[string]any{"link_to": "117"}
		}
	}
	res, err := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "sess=abc", Name: "Every type", Publish: true, Sections: []AlphaSection{{Name: "Main", Fields: fields}}})
	if err != nil || res.Error != "" {
		t.Fatalf("err %v, result %q", err, res.Error)
	}
	added := 0
	for _, call := range f.calls {
		if strings.Contains(call, "/formdesign/addfield/") {
			added++
		}
	}
	if added != len(types) || !res.Published || len(res.Fields) != len(types) {
		t.Fatalf("added %d of %d, published %v", added, len(types), res.Published)
	}
	for _, m := range res.Fields {
		if m.GUID != guids[m.Type] || m.ID == 0 {
			t.Fatalf("%s: guid %s id %d", m.Label, m.GUID, m.ID)
		}
	}
}

// Calculation Round's Math Function carries calc_type too, but it's a list of functions, not a field.
func TestAlphaOnlyCalcFieldsAreFieldPickers(t *testing.T) {
	panel := `<input type="hidden" name="special_property" property="calc_field" calc_type="numeric" value="" />
		<label>Math Function</label><select name="special_property" property="math_function" calc_type="numeric"><option value="round">Round</option><option value="ceil">Round Up</option></select>
		<input type="hidden" name="special_property" property="calc_field_date" calc_type="date" value="" />`
	by := map[string]AlphaPropDef{}
	for _, d := range propertyDefs(panel) {
		by[d.Property] = d
	}
	if by["calc_field"].Kind != "field" || by["calc_field"].Ref != "numeric" || by["calc_field_date"].Ref != "date" {
		t.Fatalf("inputs: %+v", by)
	}
	if m := by["math_function"]; m.Kind != "select" || len(m.Choices) != 2 || m.Label != "Math Function" {
		t.Fatalf("math function: %+v", m)
	}
	if !isFieldRef("calc_field") || !isFieldRef("calc_field_span") || isFieldRef("math_function") {
		t.Fatal("isFieldRef")
	}
}

func TestAlphaLearnFetchesQueriesPerForm(t *testing.T) {
	_, _, base := setupDesigner(t)
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	c, _, err := learnCatalog(base, "sess=abc")
	if err != nil {
		t.Fatal(err)
	}
	if q := c.Queries["4"]; len(q) != 2 || q[1].Value != "9" || q[1].Label != "Case & managers" {
		t.Fatalf("queries of form 4: %+v", c.Queries)
	}
	if q, ok := c.Queries["5"]; !ok || len(q) != 0 {
		t.Fatalf("form 5 has no queries: %+v", c.Queries)
	}
}

func TestFormProps(t *testing.T) {
	sections := []AlphaSection{{Name: "Main", Fields: []AlphaFormField{
		{Label: "Case number", Type: 1, Required: true, Duplicate: true, GUID: "11111111-1111-4111-8111-111111111111"},
		{Label: "Notes", Type: 4, Required: true, GUID: "22222222-2222-4222-8222-222222222222"},
		{Label: "Nickname", Type: 1, GUID: "33333333-3333-4333-8333-333333333333"},
	}}}
	build := func(parent int, props map[string]any) (map[string]any, error) {
		clean, err := cleanSections(sections)
		if err != nil {
			t.Fatal(err)
		}
		fd, matches := buildFormData("F", "", parent, "", 0, clean)
		return fd, applyFormProps(fd, props, parent > 0, matches)
	}

	fd, err := build(0, map[string]any{
		"description": "  About this form ", "is_hidden": true, "can_copy": json.Number("1"), "program_assignment_type": "2",
		"record_name_field_guid": "11111111-1111-4111-8111-111111111111", "is_bulk": 1, "record_limit": 3,
	})
	if err != nil {
		t.Fatal(err)
	}
	if fd["description"] != "About this form" || fd["is_hidden"] != 1 || fd["can_copy"] != 1 || fd["program_assignment_type"] != "2" || fd["record_name_field_guid"] != "11111111-1111-4111-8111-111111111111" {
		t.Fatalf("tier 1 settings: %v %v %v %v %v", fd["description"], fd["is_hidden"], fd["can_copy"], fd["program_assignment_type"], fd["record_name_field_guid"])
	}
	// Tier 2 settings don't go on a Tier 1 form; a Tier 1 form keeps its duplicate checks with copies on.
	if fd["is_bulk"] != 0 || fd["record_limit"] != 0 || fieldByGUID(fd, "11111111-1111-4111-8111-111111111111")["is_duplicate"] != 1 {
		t.Fatalf("tier 1 got tier 2 settings: %v %v", fd["is_bulk"], fd["record_limit"])
	}

	// Tier 2 with batch records: no duplicate checks. Mobile: drafts on and every section in mobile.
	fd, err = build(16, map[string]any{"is_bulk": 1, "record_limit": "2", "hide_from_docfolder": 1, "is_visible_in_mobile": 1, "record_name_field_guid": "system:creation_date"})
	if err != nil {
		t.Fatal(err)
	}
	if fd["is_bulk"] != 1 || fd["record_limit"] != "2" || fd["hide_from_docfolder"] != 1 || fieldByGUID(fd, "11111111-1111-4111-8111-111111111111")["is_duplicate"] != 0 {
		t.Fatalf("tier 2: %v %v %v", fd["is_bulk"], fd["record_limit"], fd["hide_from_docfolder"])
	}
	if fd["allow_draft_records"] != 1 {
		t.Fatal("mobile should allow drafts")
	}
	for _, s := range fd["sections"].([]any) {
		if s.(map[string]any)["is_visible_in_mobile"] != 1 {
			t.Fatal("mobile should show every section")
		}
	}
	creation := fd["record_name_field_guid"].(string)
	if f := fieldByGUID(fd, creation); f == nil || f["label"] != "Creation Date" {
		t.Fatalf("record name: %v", creation)
	}

	// What the designer wouldn't allow.
	for name, props := range map[string]map[string]any{
		"not required": {"record_name_field_guid": "33333333-3333-4333-8333-333333333333"},
		"type":         {"record_name_field_guid": "22222222-2222-4222-8222-222222222222"},
		"not on form":  {"record_name_field_guid": "44444444-4444-4444-8444-444444444444"},
		"unknown":      {"is_secret": 1},
		"flag":         {"is_hidden": 2},
		"choice":       {"program_assignment_type": "5"},
		"negative":     {"record_limit": -1},
	} {
		if _, err := build(16, props); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestAlphaTier2(t *testing.T) {
	f, c, base := setupDesigner(t)
	f.tier2Path = "/formdesign/new/parent_id/7/state_id/new" // the second address the toolkit tries
	res, err := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "sess=abc", Name: "Visits", ParentID: 7, Publish: true,
		Sections: []AlphaSection{{Name: "Visit", Fields: []AlphaFormField{{Label: "Visit type", Type: 1, Duplicate: true}, {Label: "Notes", Type: 4, Duplicate: true}}}}})
	if err != nil || res.Error != "" {
		t.Fatalf("err %v, result error %q, steps %+v", err, res.Error, res.Steps)
	}
	if res.StateID != "225" || res.FormID != 121 || res.ParentID != 7 {
		t.Fatalf("result: %+v", res)
	}
	calls := strings.Join(f.calls, "\n")
	for _, want := range []string{
		"GET /formdesign/new/state_id/new/parent_id/7", // tried first: a Tier 1 draft, passed over
		"GET /formdesign/new/parent_id/7/state_id/new",
		"POST /formdesign/addfield/field_type/1/field_id/6/tier2/1",
		"POST /formdesign/save/type/publish/state_id/225/parent_id/7/modify_template/false",
	} {
		if !strings.Contains(calls, want) {
			t.Errorf("missing call %q in:\n%s", want, calls)
		}
	}
	fd := f.published
	if fd["parent_id"] != "7" || fd["parent_guid"] != "parent-guid" || fd["sort_order"] != "3" || fd["state_id"] != "225" {
		t.Fatalf("form_data: parent %v, parent guid %v, sort %v, state %v", fd["parent_id"], fd["parent_guid"], fd["sort_order"], fd["state_id"])
	}
	fields := fd["sections"].([]any)[0].(map[string]any)["fields"].([]any)
	if fields[0].(map[string]any)["is_duplicate"] != float64(1) || fields[1].(map[string]any)["is_duplicate"] != float64(0) {
		t.Fatalf("duplicate checks: text %v, multi-line %v (Tier 2 allows none on Multi-Line)", fields[0].(map[string]any)["is_duplicate"], fields[1].(map[string]any)["is_duplicate"])
	}
}

func TestAlphaTier2WithoutATier2DraftPublishesNothing(t *testing.T) {
	f, c, base := setupDesigner(t)
	res, err := createFormAlpha(c, AlphaFormRequest{Base: base, Cookie: "sess=abc", Name: "Visits", ParentID: 7, Publish: true,
		Sections: []AlphaSection{{Name: "Visit", Fields: []AlphaFormField{{Label: "Visit type"}}}}})
	if err != nil || !strings.Contains(res.Error, "Tier 2 draft") || res.Published {
		t.Fatalf("err %v, result %+v", err, res)
	}
	for _, c := range f.calls {
		if strings.Contains(c, "/save/") || strings.Contains(c, "/addfield/") {
			t.Fatalf("a call after no Tier 2 draft: %s", c)
		}
	}
	if n := strings.Count(strings.Join(f.calls, "\n"), "GET /formdesign/new/"); n != 3 {
		t.Fatalf("tried %d addresses, want 3", n)
	}
}

func TestAlphaTier2ParentMustBeTier1(t *testing.T) {
	_, c, base := setupDesigner(t)
	_, err := alphaDefinition(c, AlphaFormRequest{Base: base, Name: "X", ParentID: 8, Sections: []AlphaSection{{Name: "A", Fields: []AlphaFormField{{Label: "A"}}}}})
	if err == nil || !strings.Contains(err.Error(), "Tier 2 form") {
		t.Fatalf("err %v", err)
	}
}

func TestHiddenValues(t *testing.T) {
	v := hiddenValues(`<input type="hidden" id="parent_id" name="parent_id" value="16"/><input type="hidden" id="restricted" value ="0"/><input type="text" id="form_label" value="x"/><input type="hidden" id="tier2" name="tier2" value=""/>`)
	if v["parent_id"] != "16" || v["restricted"] != "0" || v["tier2"] != "" || len(v) != 3 {
		t.Fatalf("%v", v)
	}
}

func TestAlphaTier2UnderAnOlderFormWithoutAGUID(t *testing.T) {
	_, c, base := setupDesigner(t)
	def, err := alphaDefinition(c, AlphaFormRequest{Base: base, Name: "X", ParentID: 84, Sections: []AlphaSection{{Name: "A", Fields: []AlphaFormField{{Label: "A"}}}}})
	if err != nil || def.FormData["parent_id"] != "84" || def.FormData["parent_guid"] != "" {
		t.Fatalf("err %v, parent %v, parent guid %q", err, def.FormData["parent_id"], def.FormData["parent_guid"])
	}
	if _, err := alphaDefinition(c, AlphaFormRequest{Base: base, Name: "X", ParentID: 999, Sections: []AlphaSection{{Name: "A", Fields: []AlphaFormField{{Label: "A"}}}}}); err == nil {
		t.Fatal("a parent that isn't in the organization should fail")
	}
}
