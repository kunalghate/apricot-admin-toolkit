package main

// ALPHA: creating a form through the Apricot Form Designer's own calls. There is no API for this,
// so it uses the web app's endpoints with the user's signed-in browser session, as captured from
// the designer on 2026-11-30:
//
//  1. GET  /formdesign/new/state_id/new        → 302 to /formdesign/index/state_id/{draft}
//  2. GET  /formdesign/index/state_id/{draft}  → page with <meta name="csrf-token">
//  3. POST /formdesign/addfield/field_type/{type}/field_id/{index}/tier2/   guid=…   (each field)
//     → the field's properties panel. Its inputs named "special_property" are exactly what the
//     designer sends as the field's special_properties (field.js, specialfieldproperty.js), so the
//     toolkit reads them from here instead of keeping its own list per field type.
//  4. POST /formdesign/save/type/save/state_id/{draft}/parent_id/{p}/modify_template/false   form_data=<json>
//  5. POST /formdesign/save/type/publish/…   same body: this creates the form
//
// The answers carry only the draft ID. The form and its fields keep the GUIDs we send, so the
// public API finds them afterwards. Two ways to run it: the user's Apricot tab runs a script (the
// page's CreateForm.tsx has the same steps in JavaScript), or this server with a pasted Cookie
// header, used for one request and never kept.

import (
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

type AlphaFormRequest struct {
	Base     string         `json:"base"`
	Cookie   string         `json:"cookie"`
	Name     string         `json:"name"`
	ParentID int            `json:"parentId"`
	Sections []AlphaSection `json:"sections"`
	Publish  bool           `json:"publish"`
	// Minimal: only the draft, the page (for the CSRF token) and publish. No addfield calls, so
	// fields other than Text go without their properties.
	Minimal bool `json:"minimal"`
	// Form-level settings (the designer's Form Properties), by their form_data name. See alphaFormProps.
	FormProps map[string]any `json:"formProps,omitempty"`
	// Form logic rules: fields by GUID, sections by name. Any rule turns form logic on.
	Rules []AlphaRule `json:"rules,omitempty"`
}

type AlphaStep struct {
	Name   string `json:"name"`
	Method string `json:"method"`
	Path   string `json:"path"`
	Status int    `json:"status"`
	Ok     bool   `json:"ok"`
	Detail string `json:"detail,omitempty"`
	Ms     int64  `json:"ms"`
}

type AlphaFormResult struct {
	StateID   string `json:"stateId"`
	FormGUID  string `json:"formGuid"`
	Published bool   `json:"published"`
	FormID    int    `json:"formId,omitempty"`
	// The created form's parent, as the API reports it (0: Tier 1).
	ParentID int               `json:"parentId"`
	Fields   []AlphaFieldMatch `json:"fields"`
	Steps    []AlphaStep       `json:"steps"`
	Error    string            `json:"error,omitempty"`
	// The exact form_data sent, for comparing with a capture from the browser.
	FormData json.RawMessage `json:"formData,omitempty"`
}

var (
	csrfMeta   = regexp.MustCompile(`<meta\s+name="csrf-token"\s+content="([^"]+)"`)
	stateInURL = regexp.MustCompile(`/state_id/(\d+)`)
)

// designerBaseOK keeps the session cookie from going anywhere but Apricot. Tests replace it.
var designerBaseOK = func(u *url.URL) bool {
	h := u.Hostname()
	return u.Scheme == "https" && (strings.HasSuffix(h, ".socialsolutions.com") || strings.HasSuffix(h, ".bonterra.network") || strings.HasSuffix(h, ".bonterratech.com"))
}

func validDesignerBase(raw string) (string, error) {
	if raw == "" {
		raw = "https://apricot.socialsolutions.com"
	}
	u, err := url.Parse(strings.TrimRight(raw, "/"))
	if err != nil || !designerBaseOK(u) {
		return "", httpErr(400, "The Apricot address must be https:// on socialsolutions.com, bonterra.network or bonterratech.com.")
	}
	return u.Scheme + "://" + u.Host, nil
}

// cleanSections keeps sections and fields that have a name, and options that aren't empty.
// hiddenValues: the designer page's hidden inputs by id (state_id, parent_id, tier2, form_sort_order…).
func hiddenValues(page string) map[string]string {
	out := map[string]string{}
	for _, tag := range inputTag.FindAllString(page, -1) {
		a := tagAttrs(tag)
		if strings.EqualFold(a["type"], "hidden") && a["id"] != "" {
			out[a["id"]] = a["value"]
		}
	}
	return out
}

// draftPaths: where a new draft is opened. The Tier 1 address is verified. For Tier 2 the toolkit tries
// addresses that carry the parent form (Apricot's URLs take key/value pairs, as the save call's
// parent_id does) and keeps the first draft whose page says parent_id is that form. Keep this list the
// same as DRAFT_PATHS in send.tsx.
func draftPaths(parentID int) []string {
	if parentID <= 0 {
		return []string{"/formdesign/new/state_id/new"}
	}
	p := strconv.Itoa(parentID)
	return []string{
		"/formdesign/new/state_id/new/parent_id/" + p,
		"/formdesign/new/parent_id/" + p + "/state_id/new",
		"/formdesign/new/state_id/new/tier2/1/parent_id/" + p,
	}
}

// designer makes the web app's calls with the session cookie, recording each step.
type designer struct {
	base, cookie, csrf, referer string
	http                        *http.Client
	steps                       []AlphaStep
}

func (d *designer) do(name, method, path string, form url.Values) (int, string, http.Header, error) {
	var body io.Reader
	if form != nil {
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequest(method, d.base+path, body)
	if err != nil {
		return 0, "", nil, err
	}
	req.Header.Set("Cookie", d.cookie)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Apricot Admin Toolkit alpha)")
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
		req.Header.Set("Origin", d.base)
		req.Header.Set("Accept", "*/*")
	}
	if d.csrf != "" {
		req.Header.Set("X-CSRF-Token", d.csrf)
	}
	if d.referer != "" {
		req.Header.Set("Referer", d.referer)
	}
	start := time.Now()
	res, err := d.http.Do(req)
	step := AlphaStep{Name: name, Method: method, Path: path, Ms: time.Since(start).Milliseconds()}
	if err != nil {
		step.Detail = err.Error()
		d.steps = append(d.steps, step)
		return 0, "", nil, err
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	step.Status = res.StatusCode
	text := string(b)
	step.Ok = res.StatusCode < 400
	step.Detail = shortText(text)
	d.steps = append(d.steps, step)
	return res.StatusCode, text, res.Header, nil
}

func (d *designer) note(detail string, ok bool) {
	if n := len(d.steps); n > 0 {
		d.steps[n-1].Ok = ok
		d.steps[n-1].Detail = detail
	}
}

// shortText keeps a JSON answer whole and cuts HTML to a hint, without echoing tokens back.
func shortText(s string) string {
	s = strings.TrimSpace(s)
	s = csrfMeta.ReplaceAllString(s, `<meta name="csrf-token" content="…">`)
	if strings.HasPrefix(s, "{") && len(s) < 600 {
		return s
	}
	s = strings.Join(strings.Fields(s), " ")
	if len(s) > 160 {
		s = s[:160] + "…"
	}
	return s
}

// ── Reading a field's properties panel ──────────────────────────────────────

var (
	inputTag    = regexp.MustCompile(`(?is)<input\b[^>]*>`)
	selectTag   = regexp.MustCompile(`(?is)<select\b([^>]*)>(.*?)</select>`)
	textareaTag = regexp.MustCompile(`(?is)<textarea\b([^>]*)>(.*?)</textarea>`)
	optionTag   = regexp.MustCompile(`(?is)<option\b([^>]*)>`)
	attrRe      = regexp.MustCompile(`(?is)([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))|\b(checked|selected)\b`)
)

func tagAttrs(tag string) map[string]string {
	a := map[string]string{}
	for _, m := range attrRe.FindAllStringSubmatch(tag, -1) {
		if m[5] != "" {
			a[strings.ToLower(m[5])] = "1"
			continue
		}
		a[strings.ToLower(m[1])] = html.UnescapeString(m[2] + m[3] + m[4])
	}
	return a
}

// specialProps reads a properties panel the way the designer's JavaScript does: every element whose
// name starts with special_property (field.js: [name^='special_property']), in page order;
// checkboxes as 1 or 0, only the checked radio button.
func specialProps(panel string, index int) []map[string]any {
	type found struct {
		at    int
		prop  map[string]any
		radio bool
	}
	var all []found
	add := func(at int, a map[string]string, value any) {
		if !strings.HasPrefix(a["name"], "special_property") || a["property"] == "" {
			return
		}
		all = append(all, found{at, map[string]any{"field_id": strconv.Itoa(index), "type": a["property"], "value": value}, false})
	}
	for _, loc := range inputTag.FindAllStringIndex(panel, -1) {
		a := tagAttrs(panel[loc[0]:loc[1]])
		switch strings.ToLower(a["type"]) {
		case "checkbox":
			if a["property"] == "attach_files" || a["property"] == "shared_files" {
				v := ""
				if a["checked"] != "" {
					v = a["value"]
				}
				add(loc[0], a, v)
			} else if a["checked"] != "" {
				add(loc[0], a, 1)
			} else {
				add(loc[0], a, 0)
			}
		case "radio":
			if a["checked"] != "" {
				add(loc[0], a, a["value"])
			}
		case "button", "submit":
		default:
			add(loc[0], a, a["value"])
		}
	}
	for _, m := range selectTag.FindAllStringSubmatchIndex(panel, -1) {
		a := tagAttrs(panel[m[2]:m[3]])
		value, first := "", true
		for _, o := range optionTag.FindAllStringSubmatch(panel[m[4]:m[5]], -1) {
			oa := tagAttrs(o[0])
			if first || oa["selected"] != "" {
				value, first = oa["value"], false
			}
			if oa["selected"] != "" {
				break
			}
		}
		add(m[0], a, value)
	}
	for _, m := range textareaTag.FindAllStringSubmatchIndex(panel, -1) {
		add(m[0], tagAttrs(panel[m[2]:m[3]]), html.UnescapeString(panel[m[4]:m[5]]))
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].at < all[j].at })
	out := []map[string]any{}
	for _, f := range all {
		out = append(out, f.prop)
	}
	return out
}

// ── Creating the form ───────────────────────────────────────────────────────

func createFormAlpha(c *ApricotClient, req AlphaFormRequest) (AlphaFormResult, error) {
	base, err := validDesignerBase(req.Base)
	if err != nil {
		return AlphaFormResult{}, err
	}
	cookie := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(req.Cookie), "Cookie:"))
	if cookie == "" || strings.ContainsAny(cookie, "\r\n") {
		return AlphaFormResult{}, httpErr(400, "Paste the Cookie header of a request to Apricot, on one line.")
	}
	def, err := alphaDefinition(c, req)
	if err != nil {
		return AlphaFormResult{}, err
	}

	d := &designer{base: base, cookie: cookie, http: &http.Client{
		Timeout:       60 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
	out := AlphaFormResult{FormGUID: def.FormGUID, Fields: def.Fields}
	finish := func(msg string) (AlphaFormResult, error) {
		out.Steps = d.steps
		out.Error = msg
		if b, err := json.Marshal(def.FormData); err == nil {
			out.FormData = b
		}
		return out, nil
	}

	// 1 and 2. A new draft, and its designer page (the CSRF token, and the draft's tier).
	var page, pageHTML string
	var hidden map[string]string
	opened := false
	for _, path := range draftPaths(req.ParentID) {
		status, _, hdr, err := d.do("Open a new draft", "GET", path, nil)
		if err != nil {
			return finish("Can't reach " + base + ".")
		}
		loc := hdr.Get("Location")
		m := stateInURL.FindStringSubmatch(loc)
		if status < 300 || status >= 400 || m == nil {
			d.note(fmt.Sprintf("Expected a redirect to /formdesign/index/state_id/…, got %d %s", status, loc), false)
			continue
		}
		opened = true
		page = "/formdesign/index/state_id/" + m[1]
		if u, err := url.Parse(loc); err == nil && strings.HasPrefix(u.Path, "/formdesign/index/") {
			page = u.Path
		}
		_, text, _, err := d.do("Open the designer page", "GET", page, nil)
		if err != nil {
			return finish("Can't open the designer page.")
		}
		hidden = hiddenValues(text)
		if req.ParentID > 0 && hidden["parent_id"] != strconv.Itoa(req.ParentID) {
			d.note(fmt.Sprintf("Draft %s is not under form %d (parent_id %q, tier2 %q)", m[1], req.ParentID, hidden["parent_id"], hidden["tier2"]), false)
			continue
		}
		out.StateID, pageHTML = m[1], text
		break
	}
	if !opened {
		return finish("The cookie isn't signed in to Apricot, or the session ended. Copy a fresh Cookie header.")
	}
	if out.StateID == "" {
		return finish(fmt.Sprintf("Apricot didn't open a Tier 2 draft under form %d at any address the toolkit knows. Nothing was saved or published. Record a HAR of creating a Tier 2 form in Apricot and share it, so the toolkit can learn the address.", req.ParentID))
	}
	def.FormData["state_id"] = out.StateID
	tier2 := hidden["tier2"]
	if req.ParentID > 0 {
		// The designer's own position for the new form among its parent's Tier 2 forms.
		if n, err := strconv.Atoi(hidden["form_sort_order"]); err == nil {
			def.FormData["sort_order"] = strconv.Itoa(n)
		}
		d.note(fmt.Sprintf("Draft %s, Tier 2 under form %d (tier2 %q)", out.StateID, req.ParentID, tier2), true)
	} else {
		d.note("Draft "+out.StateID, true)
	}
	t := csrfMeta.FindStringSubmatch(pageHTML)
	if t == nil {
		d.note("No csrf-token in the page", false)
		return finish("The designer page has no CSRF token. The session may have ended.")
	}
	d.csrf, d.referer = t[1], base+page
	d.note("Got the CSRF token", true)

	savePath := func(kind string) string {
		return fmt.Sprintf("/formdesign/save/type/%s/state_id/%s/parent_id/%d/modify_template/false", kind, out.StateID, req.ParentID)
	}
	saveOK := func(text string) bool {
		var r struct{ Status string }
		return json.Unmarshal([]byte(text), &r) == nil && strings.EqualFold(r.Status, "success")
	}

	// 3 and 4. What the designer does while you work: add each field (its properties come back),
	// then save the draft.
	if !req.Minimal {
		// Like the designer: register each section after the first (form.js addSection), then add the fields.
		for _, id := range addedSectionIDs(def.FormData) {
			if _, _, _, err := d.do("Add section "+id, "POST", "/formdesign/addsection", url.Values{"state_id": {out.StateID}, "section_id": {id}}); err != nil {
				return finish("A call failed: " + err.Error())
			}
		}
		kinds := map[string]string{} // each field's kind for form logic, from its panel
		for _, f := range def.Fields {
			_, panel, _, err := d.do("Add "+alphaFieldTypes[f.Type]+": "+f.Label, "POST", fmt.Sprintf("/formdesign/addfield/field_type/%d/field_id/%d/tier2/%s", f.Type, f.Index, url.PathEscape(tier2)), url.Values{"guid": {f.GUID}})
			if err != nil {
				return finish("A call failed: " + err.Error())
			}
			props := applyProps(specialProps(panel, f.Index), f)
			fieldByGUID(def.FormData, f.GUID)["special_properties"] = props
			names := []string{}
			for _, p := range props {
				names = append(names, p["type"].(string))
			}
			d.note(fmt.Sprintf("%d properties: %s", len(props), strings.Join(names, ", ")), true)
			kinds[f.GUID] = conditionType(panel)
		}
		// Each rule's test must be one Apricot offers for the field's kind. Checked before the draft is saved.
		if wrong := ruleKindProblems(def.FormData, kinds); len(wrong) > 0 {
			return finish("The draft wasn't saved. " + strings.Join(wrong, " ") + " Change or remove the rule.")
		}
	}
	body, _ := json.Marshal(def.FormData)
	values := url.Values{"form_data": {string(body)}}
	if !req.Minimal {
		_, text, _, err := d.do("Save the draft", "POST", savePath("save"), values)
		if err != nil {
			return finish("A call failed: " + err.Error())
		}
		if !saveOK(text) {
			d.note(shortText(text), false)
			return finish("Apricot didn't accept the draft.")
		}
	}

	// 5. Publish: this makes the form.
	if req.Publish {
		_, text, _, err := d.do("Publish", "POST", savePath("publish"), values)
		if err != nil {
			return finish("A call failed: " + err.Error())
		}
		if !saveOK(text) {
			d.note(shortText(text), false)
			return finish("Apricot didn't publish the form.")
		}
		out.Published = true
		id, parent, ids := findFormByGUID(c, out.FormGUID)
		if id == 0 {
			return finish("Apricot said the form is published, but the API can't find a form with its GUID. Is the cookie from the same organization as this connection?")
		}
		out.FormID, out.ParentID = id, parent
		for i := range out.Fields {
			out.Fields[i].ID = ids[out.Fields[i].GUID]
		}
		if parent != req.ParentID {
			return finish(fmt.Sprintf("Form %d was created, but Apricot put it under form %d instead of form %d (0 means Tier 1).", id, parent, req.ParentID))
		}
	}
	return finish("")
}

// formDefaults: the next position in the forms list, and the parent form's GUID (Tier 2; empty for older
// forms that have none), from the public API.
func formDefaults(c *ApricotClient, parentID int) (int, string, error) {
	list, err := c.listAll("/forms", nil)
	if err != nil {
		return 0, "", err
	}
	sortOrder, parentGUID, found := 0, "", false
	for _, f := range list {
		a := attrsOf(f)
		if n := toInt(a["sort_order"]); n >= sortOrder {
			sortOrder = n + 1
		}
		if parentID > 0 && resourceID(f) == parentID {
			if toInt(a["parent_id"]) != 0 {
				return 0, "", httpErr(400, fmt.Sprintf("Form %d is a Tier 2 form. A Tier 2 form goes under a Tier 1 form.", parentID))
			}
			// Older forms have no GUID (the API gives null); the designer then sends an empty parent_guid.
			found, parentGUID = true, stringify(a["guid"])
		}
	}
	if parentID > 0 && !found {
		return 0, "", httpErr(400, fmt.Sprintf("Form %d isn't in this connection's organization.", parentID))
	}
	return sortOrder, parentGUID, nil
}

// AlphaDefinition is the form to create. The Apricot-tab script fills in state_id and each field's
// special_properties (from addfield) before it saves.
type AlphaDefinition struct {
	FormData map[string]any    `json:"formData"`
	FormGUID string            `json:"formGuid"`
	Fields   []AlphaFieldMatch `json:"fields"`
	ParentID int               `json:"parentId"`
}

func alphaDefinition(c *ApricotClient, req AlphaFormRequest) (AlphaDefinition, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return AlphaDefinition{}, httpErr(400, "Enter a name for the form.")
	}
	sections, err := cleanSections(req.Sections)
	if err != nil {
		return AlphaDefinition{}, err
	}
	sortOrder, parentGUID, err := formDefaults(c, req.ParentID)
	if err != nil {
		return AlphaDefinition{}, err
	}
	fd, matches := buildFormData(name, "", req.ParentID, parentGUID, sortOrder, sections)
	if err := applyFormProps(fd, req.FormProps, req.ParentID > 0, matches); err != nil {
		return AlphaDefinition{}, err
	}
	if err := applyRules(fd, req.Rules); err != nil {
		return AlphaDefinition{}, err
	}
	return AlphaDefinition{FormData: fd, FormGUID: fd["guid"].(string), Fields: matches, ParentID: req.ParentID}, nil
}

// findFormByGUID returns the form's ID, its parent (0: Tier 1) and its fields' IDs by GUID, through the
// public API.
func findFormByGUID(c *ApricotClient, guid string) (int, int, map[string]int) {
	list, err := c.listAll("/forms", nil)
	if err != nil {
		return 0, 0, nil
	}
	for _, f := range list {
		if stringify(attrsOf(f)["guid"]) != guid {
			continue
		}
		id := resourceID(f)
		ids := map[string]int{}
		if fl, err := c.listAll("/forms/"+strconv.Itoa(id)+"/fields", nil); err == nil {
			for _, x := range fl {
				ids[stringify(attrsOf(x)["guid"])] = resourceID(x)
			}
		}
		return id, toInt(attrsOf(f)["parent_id"]), ids
	}
	return 0, 0, nil
}

// ── Learning each field type's settings ─────────────────────────────────────

type AlphaChoice struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// AlphaPropDef is one setting of a field type, as its properties panel shows it.
type AlphaPropDef struct {
	Property string        `json:"property"`
	Kind     string        `json:"kind"` // checkbox, text, number, select, radio, textarea, hidden
	Label    string        `json:"label"`
	Default  any           `json:"default"`
	Choices  []AlphaChoice `json:"choices,omitempty"`
	// Settings that hold another field's GUID: "numeric", "date" or "time" (the calculation inputs'
	// calc_type), or "link" (a Link field on this form). Kind is then "field".
	Ref string `json:"ref,omitempty"`
}

type AlphaCatalog struct {
	LearnedAt string                 `json:"learnedAt"`
	Types     map[int][]AlphaPropDef `json:"types"`
	// Queries by form ID, for Dynamic Dropdown and Checkboxes: the designer loads them when a form is
	// chosen (linking.js getQueries), so learning asks for each form those types can link to.
	Queries map[string][]AlphaChoice `json:"queries,omitempty"`
}

var (
	labelTag   = regexp.MustCompile(`(?is)<label\b([^>]*)>(.*?)</label>`)
	headingTag = regexp.MustCompile(`(?is)<h3\b([^>]*)>(.*?)</h3>`)
	anyTag     = regexp.MustCompile(`(?s)<[^>]*>`)
)

func plainText(s string) string {
	return strings.Join(strings.Fields(html.UnescapeString(anyTag.ReplaceAllString(s, " "))), " ")
}

// propertyDefs lists a properties panel's settings with their labels, kinds, defaults and choices.
func propertyDefs(panel string) []AlphaPropDef {
	labels := map[string]string{}
	for _, m := range labelTag.FindAllStringSubmatch(panel, -1) {
		if id := tagAttrs("<label " + m[1] + ">")["for"]; id != "" {
			labels[id] = plainText(m[2])
		}
	}
	for _, m := range headingTag.FindAllStringSubmatch(panel, -1) {
		if id := tagAttrs("<h3 " + m[1] + ">")["for"]; id != "" && labels[id] == "" {
			labels[id] = plainText(m[2])
		}
	}
	// Every control's place, to find the label written just before one (<div><label>Hint</label><input>).
	var controls [][]int
	for _, re := range []*regexp.Regexp{inputTag, selectTag, textareaTag} {
		controls = append(controls, re.FindAllStringIndex(panel, -1)...)
	}
	sort.Slice(controls, func(i, j int) bool { return controls[i][0] < controls[j][0] })
	nearby := func(pos int) string {
		prevEnd := 0
		for _, c := range controls {
			if c[0] >= pos {
				break
			}
			prevEnd = c[1]
		}
		seg := panel[prevEnd:pos]
		// Inside a <label> that isn't closed yet: the label wraps the control; its text follows it.
		if open := strings.LastIndex(strings.ToLower(seg), "<label"); open >= 0 && !strings.Contains(strings.ToLower(seg[open:]), "</label>") {
			if end := strings.Index(strings.ToLower(panel[pos:]), "</label>"); end >= 0 {
				return plainText(panel[prevEnd+open : pos+end])
			}
		}
		var last string
		for _, m := range labelTag.FindAllStringSubmatch(seg, -1) {
			last = plainText(m[2])
		}
		for _, m := range headingTag.FindAllStringSubmatch(seg, -1) {
			last = plainText(m[2])
		}
		return last
	}
	type at struct {
		pos int
		def AlphaPropDef
	}
	var found []at
	index := map[string]int{}
	add := func(pos int, a map[string]string, kind string, def any, choices []AlphaChoice) {
		if !strings.HasPrefix(a["name"], "special_property") || a["property"] == "" {
			return
		}
		// A radio button's own label names its choice; the group is named by its title, or its property.
		label := labels[a["id"]]
		if label == "" {
			label = nearby(pos)
		}
		if kind == "radio" {
			label = ""
		}
		if label == "" {
			label = a["title"]
		}
		if label == "" {
			label = strings.Join(strings.FieldsFunc(a["property"], func(r rune) bool { return r == '_' || r == '-' }), " ")
		}
		if _, ok := index[a["property"]]; ok && kind != "radio" {
			return // a repeated setting: the first one stands
		}
		if i, ok := index[a["property"]]; ok && kind == "radio" {
			found[i].def.Choices = append(found[i].def.Choices, choices...)
			if def != nil {
				found[i].def.Default = def
			}
			return
		}
		index[a["property"]] = len(found)
		d := AlphaPropDef{Property: a["property"], Kind: kind, Label: label, Default: def, Choices: choices}
		// Only calc_field inputs hold a field's GUID (calculations.js turns them into field lists).
		if ct := a["calc_type"]; ct != "" && strings.HasPrefix(a["property"], "calc_field") {
			d.Kind, d.Ref, d.Choices = "field", ct, nil
		} else if a["property"] == "linking_field_guid" {
			d.Kind, d.Ref, d.Choices = "field", "link", nil
		}
		found = append(found, at{pos, d})
	}
	for _, loc := range inputTag.FindAllStringIndex(panel, -1) {
		a := tagAttrs(panel[loc[0]:loc[1]])
		switch t := strings.ToLower(a["type"]); t {
		case "checkbox":
			add(loc[0], a, "checkbox", map[bool]int{true: 1, false: 0}[a["checked"] != ""], nil)
		case "radio":
			var def any
			if a["checked"] != "" {
				def = a["value"]
			}
			label := labels[a["id"]]
			if label == "" {
				label = nearby(loc[0])
			}
			if label == "" {
				label = a["value"]
			}
			add(loc[0], a, "radio", def, []AlphaChoice{{Value: a["value"], Label: label}})
		case "button", "submit":
		case "hidden", "number":
			add(loc[0], a, t, a["value"], nil)
		default:
			add(loc[0], a, "text", a["value"], nil)
		}
	}
	for _, m := range selectTag.FindAllStringSubmatchIndex(panel, -1) {
		a := tagAttrs(panel[m[2]:m[3]])
		var choices []AlphaChoice
		def, first := "", true
		for _, o := range regexp.MustCompile(`(?is)<option\b([^>]*)>(.*?)</option>`).FindAllStringSubmatch(panel[m[4]:m[5]], -1) {
			oa := tagAttrs("<option " + o[1] + ">")
			choices = append(choices, AlphaChoice{Value: oa["value"], Label: plainText(o[2])})
			if first || oa["selected"] != "" {
				def, first = oa["value"], false
			}
		}
		add(m[0], a, "select", def, choices)
	}
	for _, m := range textareaTag.FindAllStringSubmatchIndex(panel, -1) {
		add(m[0], tagAttrs(panel[m[2]:m[3]]), "textarea", html.UnescapeString(panel[m[4]:m[5]]), nil)
	}
	sort.SliceStable(found, func(i, j int) bool { return found[i].pos < found[j].pos })
	out := []AlphaPropDef{}
	for _, f := range found {
		out = append(out, f.def)
	}
	return out
}

// dynamicLinkForms are the forms Dynamic Dropdown and Checkboxes can link to (their link_to choices).
func dynamicLinkForms(c AlphaCatalog) []string {
	seen := map[string]bool{}
	var out []string
	for _, t := range []int{49, 50} {
		for _, d := range c.Types[t] {
			if d.Property != "link_to" {
				continue
			}
			for _, ch := range d.Choices {
				if ch.Value != "" && !seen[ch.Value] && regexp.MustCompile(`^\d+$`).MatchString(ch.Value) {
					seen[ch.Value] = true
					out = append(out, ch.Value)
				}
			}
		}
	}
	return out
}

// queryChoices reads getqueries' answer: <option> tags for the Query list, without the empty one.
func queryChoices(html string) []AlphaChoice {
	out := []AlphaChoice{}
	for _, o := range regexp.MustCompile(`(?is)<option\b([^>]*)>(.*?)</option>`).FindAllStringSubmatch(html, -1) {
		a := tagAttrs("<option " + o[1] + ">")
		if a["value"] != "" {
			out = append(out, AlphaChoice{Value: a["value"], Label: plainText(o[2])})
		}
	}
	return out
}

func catalogPath() string { return filepath.Join(dataDir(), "alpha-field-catalog.json") }

func loadCatalog() (*AlphaCatalog, error) {
	b, err := os.ReadFile(catalogPath())
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var c AlphaCatalog
	if err := json.Unmarshal(b, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

func saveCatalog(c AlphaCatalog) error {
	if len(c.Types) == 0 {
		return httpErr(400, "These field settings are empty.")
	}
	return writeJSON(catalogPath(), c, false)
}

// learnCatalog opens one draft and asks the designer for each offered field type's panel. The draft
// is never saved or published, so no form is made.
func learnCatalog(base, cookie string) (AlphaCatalog, []AlphaStep, error) {
	base, err := validDesignerBase(base)
	if err != nil {
		return AlphaCatalog{}, nil, err
	}
	cookie = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(cookie), "Cookie:"))
	if cookie == "" || strings.ContainsAny(cookie, "\r\n") {
		return AlphaCatalog{}, nil, httpErr(400, "Paste the Cookie header of a request to Apricot, on one line.")
	}
	d := &designer{base: base, cookie: cookie, http: &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	status, _, hdr, err := d.do("Open a new draft", "GET", "/formdesign/new/state_id/new", nil)
	m := stateInURL.FindStringSubmatch(hdr.Get("Location"))
	if err != nil || status < 300 || status >= 400 || m == nil {
		return AlphaCatalog{}, d.steps, httpErr(400, "The cookie isn't signed in to Apricot, or the session ended. Copy a fresh Cookie header.")
	}
	page := "/formdesign/index/state_id/" + m[1]
	_, pageHTML, _, _ := d.do("Open the designer page", "GET", page, nil)
	t := csrfMeta.FindStringSubmatch(pageHTML)
	if t == nil {
		return AlphaCatalog{}, d.steps, httpErr(400, "The designer page has no CSRF token. The session may have ended.")
	}
	d.csrf, d.referer = t[1], base+page
	c := AlphaCatalog{LearnedAt: nowISO(), Types: map[int][]AlphaPropDef{}}
	types := []int{}
	for id := range alphaFieldTypes {
		types = append(types, id)
	}
	sort.Ints(types)
	for i, id := range types {
		_, panel, _, err := d.do("Settings of "+alphaFieldTypes[id], "POST", fmt.Sprintf("/formdesign/addfield/field_type/%d/field_id/%d/tier2/", id, 6+i), url.Values{"guid": {newID()}})
		if err != nil {
			return c, d.steps, err
		}
		c.Types[id] = propertyDefs(panel)
		d.note(fmt.Sprintf("%d settings", len(c.Types[id])), true)
	}
	c.Queries = map[string][]AlphaChoice{}
	for _, form := range dynamicLinkForms(c) {
		_, html, _, err := d.do("Queries of form "+form, "POST", "/formdesign/getqueries/form_id/"+url.PathEscape(form), url.Values{})
		if err != nil {
			return c, d.steps, err
		}
		c.Queries[form] = queryChoices(html)
		d.note(fmt.Sprintf("%d queries", len(c.Queries[form])), true)
	}
	return c, d.steps, saveCatalog(c)
}
