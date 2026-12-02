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
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

type AlphaFormField struct {
	Label     string   `json:"label"`
	Type      int      `json:"type"`
	Required  bool     `json:"required"`
	Duplicate bool     `json:"duplicate"`
	Options   []string `json:"options,omitempty"`
	// The field's GUID, chosen by the page so other fields (calculations) can point at it. A new one
	// is made when it's missing or not a GUID.
	GUID string `json:"guid,omitempty"`
	// Where the field sits in its section's grid. Fields in one row show side by side.
	Row int `json:"row"`
	Col int `json:"col"`
	// The settings every field has. Nil: searchable, and the form's first field in Quick View.
	Settings *AlphaFieldSettings `json:"settings,omitempty"`
	// The field type's own settings (special properties), by name. They replace the defaults the
	// designer's panel has.
	Props map[string]any `json:"props,omitempty"`
}

type AlphaFieldSettings struct {
	Searchable   bool   `json:"searchable"`
	QuickView    bool   `json:"quickView"`
	Hidden       bool   `json:"hidden"`
	ReadOnly     bool   `json:"readOnly"`
	ClearOnCopy  bool   `json:"clearOnCopy"`
	Restricted   bool   `json:"restricted"`
	Tooltip      string `json:"tooltip"`
	ReferenceTag string `json:"referenceTag"`
	ExternalID   string `json:"externalId"`
}

// alphaMaxColumns is the most fields the designer puts in one row (section.js maxColumns).
const alphaMaxColumns = 9

type AlphaSection struct {
	Name   string           `json:"name"`
	Fields []AlphaFormField `json:"fields"`
}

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

type AlphaFieldMatch struct {
	Label   string `json:"label"`
	Section string `json:"section"`
	Type    int    `json:"type"`
	GUID    string `json:"guid"`
	// The designer's index for the field in this draft (addfield's field_id).
	Index int `json:"index"`
	// A required field with parts (Address Lookup): its parts are required too (field.js). Only
	// require_ settings change, so it does nothing for fields without them.
	RequireParts bool `json:"requireParts,omitempty"`
	// Settings chosen for this field, applied over the panel's defaults.
	Props map[string]any `json:"props,omitempty"`
	ID    int            `json:"id,omitempty"`
}

type AlphaFormResult struct {
	StateID   string            `json:"stateId"`
	FormGUID  string            `json:"formGuid"`
	Published bool              `json:"published"`
	FormID    int               `json:"formId,omitempty"`
	// The created form's parent, as the API reports it (0: Tier 1).
	ParentID int               `json:"parentId"`
	Fields   []AlphaFieldMatch `json:"fields"`
	Steps    []AlphaStep       `json:"steps"`
	Error     string            `json:"error,omitempty"`
	// The exact form_data sent, for comparing with a capture from the browser.
	FormData json.RawMessage `json:"formData,omitempty"`
}

// The field types the Alpha page offers (IDs from the designer's field palette).
var alphaFieldTypes = map[int]string{
	1: "Text", 2: "Numeric", 3: "Append Only", 4: "Multi-Line", 5: "Name", 6: "Address", 7: "Website", 8: "State", 9: "Zip", 11: "Email",
	13: "Decimal", 14: "Currency", 16: "Social Security Number", 17: "Date", 19: "Phone", 22: "Dropdown", 23: "Multi-Select Dropdown",
	24: "Radio Button", 26: "Checkbox", 27: "Label", 28: "Label (HTML)", 29: "Attach Doc", 30: "Time", 31: "Milestones/Goals",
	32: "Scheduler", 38: "Link", 40: "Email Trigger", 45: "Calculation (+) Add", 46: "Calculation (-) Subtract",
	47: "Calculation (×) Multiply", 48: "Calculation (÷) Divide", 49: "Dynamic Dropdown", 50: "Dynamic Checkboxes",
	56: "Calculation Date After", 57: "Calculation Date Before", 58: "Calculation Date Difference", 61: "Signature",
	62: "Likert Scale", 64: "Auto Populate", 67: "User Creation", 68: "Calculation Round", 69: "Address Lookup", 70: "Record Lock",
	72: "Image", 75: "Address Global Lookup", 76: "Masked Dropdown", 77: "Masked Radio Button", 88: "User List",
	89: "Dynamic Number", 91: "Dynamic Text", 92: "Dropdown Date", 93: "Calculation Time Difference",
	100: "Universal Address Lookup", 101: "Smart List", 102: "Attach Docs - Multiple",
}

// alphaOptionStyle is how a type's options are written: "plain" ("Yes"), "paired" ("Yes|1": a label
// and the value Apricot stores, from fieldoption.js), or "milestones" (always 10, valued 10 down to 1).
func alphaOptionStyle(t int) string {
	switch t {
	case 22, 23, 24, 26:
		return "plain"
	case 62, 76, 77:
		return "paired"
	case 31:
		return "milestones"
	}
	return ""
}

func alphaHasOptions(t int) bool { return alphaOptionStyle(t) != "" }

// Fields that hold no value of their own (labels, files, triggers, locks) can't be required,
// searched, in Quick View or part of the duplicate check.
func alphaHoldsValue(t int) bool {
	switch t {
	case 27, 28, 29, 40, 67, 70, 72, 102:
		return false
	}
	return true
}

var guidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// isFieldRef: settings whose value is another field's GUID on this form: the calculations' inputs
// (calc_field_0, calc_field, calc_field_date, calc_field_span …) and Auto Populate's link.
func isFieldRef(prop string) bool {
	return strings.HasPrefix(prop, "calc_field") || prop == "linking_field_guid"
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

// tier2NoDuplicate: field types that can't have a duplicate check on a Tier 2 form (form.js
// nondupecheck_t2_field_type_ids).
var tier2NoDuplicate = map[int]bool{3: true, 4: true, 26: true, 27: true, 28: true, 29: true, 32: true, 40: true, 45: true, 46: true, 47: true, 48: true,
	56: true, 57: true, 58: true, 61: true, 68: true, 69: true, 70: true, 72: true, 75: true, 93: true}

func cleanSections(in []AlphaSection) ([]AlphaSection, error) {
	out := []AlphaSection{}
	for _, s := range in {
		fields := []AlphaFormField{}
		for _, f := range s.Fields {
			f.Label = strings.TrimSpace(f.Label)
			if f.Label == "" {
				continue
			}
			if f.Type == 0 {
				f.Type = 1
			}
			if _, ok := alphaFieldTypes[f.Type]; !ok {
				return nil, httpErr(400, fmt.Sprintf("Field type %d isn't offered yet.", f.Type))
			}
			opts, err := cleanOptions(f)
			if err != nil {
				return nil, err
			}
			f.Options = opts
			if !alphaHoldsValue(f.Type) {
				f.Required, f.Duplicate = false, false
			}
			fields = append(fields, f)
		}
		if len(fields) == 0 {
			continue
		}
		// Rows and columns in order, with any gaps closed: 0, 1, 2 …
		sort.SliceStable(fields, func(i, j int) bool {
			if fields[i].Row != fields[j].Row {
				return fields[i].Row < fields[j].Row
			}
			return fields[i].Col < fields[j].Col
		})
		row, col, last := -1, 0, -1<<31
		for i := range fields {
			if fields[i].Row != last {
				row, col, last = row+1, 0, fields[i].Row
			} else {
				col++
			}
			if col >= alphaMaxColumns {
				return nil, httpErr(400, fmt.Sprintf("A row can have up to %d fields.", alphaMaxColumns))
			}
			fields[i].Row, fields[i].Col = row, col
		}
		s.Name = strings.TrimSpace(s.Name)
		if s.Name == "" {
			s.Name = "Main"
		}
		s.Fields = fields
		out = append(out, s)
	}
	if len(out) == 0 {
		return nil, httpErr(400, "Add at least one field.")
	}
	// Every field's GUID: kept when the page chose a good one, so references to it hold.
	seen := map[string]bool{}
	for si := range out {
		for fi := range out[si].Fields {
			f := &out[si].Fields[fi]
			if !guidRe.MatchString(f.GUID) || seen[strings.ToLower(f.GUID)] {
				f.GUID = newID()
			}
			seen[strings.ToLower(f.GUID)] = true
		}
	}
	// A calculation or Auto Populate must point at a field on this form.
	for _, sec := range out {
		for _, f := range sec.Fields {
			for k, v := range f.Props {
				if s, _ := v.(string); isFieldRef(k) && s != "" && !seen[strings.ToLower(s)] {
					return nil, httpErr(400, fmt.Sprintf("%s points at a field that isn't on the form.", f.Label))
				}
			}
		}
	}
	return out, nil
}

// cleanOptions writes a field's options the way the designer does (fieldoption.js): plain labels
// without "|", "label|value" pairs, or Milestones/Goals' ten labels valued 10 down to 1.
func cleanOptions(f AlphaFormField) ([]string, error) {
	noPipe := func(s string) string { return strings.TrimSpace(strings.ReplaceAll(s, "|", " ")) }
	switch alphaOptionStyle(f.Type) {
	case "plain":
		out := []string{}
		for _, o := range f.Options {
			if o = noPipe(o); o != "" {
				out = append(out, o)
			}
		}
		if len(out) == 0 {
			return nil, httpErr(400, fmt.Sprintf("%s needs at least one option.", f.Label))
		}
		return out, nil
	case "paired":
		out := []string{}
		for _, o := range f.Options {
			label, value, _ := strings.Cut(o, "|")
			label, value = noPipe(label), noPipe(value)
			if label == "" && value == "" {
				continue
			}
			if label == "" || value == "" {
				return nil, httpErr(400, fmt.Sprintf("Each option of %s needs a label and a value.", f.Label))
			}
			out = append(out, label+"|"+value)
		}
		if len(out) == 0 {
			return nil, httpErr(400, fmt.Sprintf("%s needs at least one option.", f.Label))
		}
		return out, nil
	case "milestones":
		out := make([]string, 10)
		for i := range out {
			label := ""
			if i < len(f.Options) {
				label = noPipe(f.Options[i])
			}
			out[i] = fmt.Sprintf("%s|%d", label, 10-i)
		}
		return out, nil
	}
	return nil, nil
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

// requireParts marks a required Name or Address field's parts as required, as the designer does.
func requireParts(props []map[string]any) {
	for _, p := range props {
		t, _ := p["type"].(string)
		if strings.HasPrefix(t, "require_") {
			if t == "require_country" || t == "require_neighborhood" || t == "require_line2" {
				p["value"] = 0
			} else {
				p["value"] = 1
			}
		}
	}
}

func isOne(v any) bool {
	switch x := v.(type) {
	case int:
		return x == 1
	case float64:
		return x == 1
	case string:
		return x == "1"
	case bool:
		return x
	}
	return false
}

// applyProps puts the field's own choices over the panel's defaults, the same way as the
// Apricot-tab script (send.tsx applyProps): a required field's parts required (field.js, for
// Address Lookup), then the chosen settings, then any required part shown (field.js).
func applyProps(props []map[string]any, f AlphaFieldMatch) []map[string]any {
	if f.RequireParts {
		requireParts(props)
	}
	for k, v := range f.Props {
		found := false
		for _, p := range props {
			if p["type"] == k {
				p["value"], found = v, true
			}
		}
		if !found {
			props = append(props, map[string]any{"field_id": strconv.Itoa(f.Index), "type": k, "value": v})
		}
	}
	for _, p := range props {
		t := p["type"].(string)
		if strings.HasPrefix(t, "require_") && isOne(p["value"]) {
			show := "show_" + strings.TrimPrefix(t, "require_")
			for _, q := range props {
				if q["type"] == show {
					q["value"] = 1
				}
			}
		}
	}
	return props
}

// fieldByGUID finds a field in form_data.
func fieldByGUID(formData map[string]any, guid string) map[string]any {
	for _, s := range formData["sections"].([]any) {
		for _, f := range s.(map[string]any)["fields"].([]any) {
			if fm := f.(map[string]any); fm["guid"] == guid {
				return fm
			}
		}
	}
	return nil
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
		for i := 2; i < len(def.FormData["sections"].([]any)); i++ {
			if _, _, _, err := d.do(fmt.Sprintf("Add section %d", i), "POST", "/formdesign/addsection", url.Values{"state_id": {out.StateID}, "section_id": {strconv.Itoa(i)}}); err != nil {
				return finish("A call failed: " + err.Error())
			}
		}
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

// textProps are a Text field's properties, as captured. Used for Text fields when addfield is skipped.
func textProps(index int) []map[string]any {
	p := func(kind string, value any) map[string]any {
		return map[string]any{"field_id": strconv.Itoa(index), "type": kind, "value": value}
	}
	return []map[string]any{p("restricted_description", ""), p("secure_field", 0), p("field-width", ""), p("default_value", ""), p("char_limit", ""), p("hint", "")}
}

// alphaFormProps: the form-level settings the page can set, by form_data name. kind is how the value is
// sent: flag (0/1), text, number (as text, like the designer's input), choice (one of the values, as
// text), field (a field's GUID). tier2: only Tier 2 forms have it. The labels and choices are in
// layout.ts (FORM_SETTINGS); they come from the designer's Form Properties panel (formdesign/formproperties).
var alphaFormProps = map[string]struct {
	kind    string
	tier2   bool
	choices []string
}{
	"description":              {kind: "text"},
	"is_hidden":                {kind: "flag"},
	"use_linked_search":        {kind: "flag"},
	"can_copy":                 {kind: "flag"},
	"is_reporting_data_source": {kind: "flag"},
	"form_logic_enabled":       {kind: "flag"},
	"allow_draft_records":      {kind: "flag"},
	"is_visible_in_mobile":     {kind: "flag"},
	"is_qv_expanded":           {kind: "flag"},
	"exclude_from_ai_snapshot": {kind: "flag"},
	"program_assignment_type":  {kind: "choice", choices: []string{"0", "1", "2"}},
	"record_name_field_guid":   {kind: "field"},
	"is_bulk":                  {kind: "flag", tier2: true},
	"record_limit":             {kind: "number", tier2: true},
	"hide_from_docfolder":      {kind: "flag", tier2: true},
}

// recordNameTypes: the field types the designer offers as the Record Name Field, when the field is
// required (form.js populateRecordNameFieldOptions). Record ID (36) and the dates (34) are always offered.
var recordNameTypes = map[int]bool{}

func init() {
	for _, t := range []int{1, 2, 5, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 29, 30, 33, 34, 36, 37, 45, 46, 47, 48, 49, 50, 56, 57, 58, 60, 61, 62, 64, 68, 72, 76, 77, 78, 79, 89, 91, 92, 93} {
		recordNameTypes[t] = true
	}
}

// formPropInt reads a flag or number the page sent (JSON number, bool or text).
func formPropInt(v any) (int, bool) {
	switch x := v.(type) {
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	case json.Number:
		n, err := x.Int64()
		return int(n), err == nil
	case int:
		return x, true
	case float64:
		return int(x), x == float64(int(x))
	case string:
		n, err := strconv.Atoi(strings.TrimSpace(x))
		return n, err == nil
	}
	return 0, false
}

// applyFormProps puts the form-level settings into form_data, and does what the designer does along
// with them: a Tier 2 form that allows copies or batch records has no duplicate checks, and a form
// visible in mobile allows drafts and shows its sections in mobile.
func applyFormProps(fd map[string]any, props map[string]any, tier2 bool, fields []AlphaFieldMatch) error {
	for key, v := range props {
		def, ok := alphaFormProps[key]
		if !ok {
			return httpErr(400, fmt.Sprintf("The form setting %q isn't offered.", key))
		}
		if def.tier2 && !tier2 {
			continue
		}
		switch def.kind {
		case "text":
			fd[key] = strings.TrimSpace(stringify(v))
		case "flag":
			n, ok := formPropInt(v)
			if !ok || (n != 0 && n != 1) {
				return httpErr(400, fmt.Sprintf("The form setting %q must be on or off.", key))
			}
			fd[key] = n
		case "number":
			n, ok := formPropInt(v)
			if !ok || n < 0 {
				return httpErr(400, fmt.Sprintf("The form setting %q must be 0 or more.", key))
			}
			fd[key] = strconv.Itoa(n)
		case "choice":
			c := stringify(v)
			if !slices.Contains(def.choices, c) {
				return httpErr(400, fmt.Sprintf("The form setting %q can't be %q.", key, c))
			}
			fd[key] = c
		case "field":
			guid := stringify(v)
			if guid == "" {
				continue // Record ID, as built
			}
			if sys := systemFieldGUID(fd, guid); sys != "" {
				fd[key] = sys
				continue
			}
			ok := false
			for _, f := range fields {
				if f.GUID == guid {
					if !recordNameTypes[f.Type] {
						return httpErr(400, fmt.Sprintf("%s can't be the Record Name Field: Apricot doesn't offer that field type.", f.Label))
					}
					if !fieldRequired(fd, guid) {
						return httpErr(400, fmt.Sprintf("%s can be the Record Name Field only if it's required.", f.Label))
					}
					ok = true
				}
			}
			if !ok {
				return httpErr(400, "The Record Name Field isn't on the form.")
			}
			fd[key] = guid
		}
	}

	sections, _ := fd["sections"].([]any)
	if tier2 && (fd["can_copy"] == 1 || fd["is_bulk"] == 1) {
		for _, s := range sections {
			for _, f := range s.(map[string]any)["fields"].([]any) {
				f.(map[string]any)["is_duplicate"] = 0
			}
		}
	}
	if fd["is_visible_in_mobile"] == 1 {
		fd["allow_draft_records"] = 1
		for _, s := range sections {
			s.(map[string]any)["is_visible_in_mobile"] = 1
		}
	}
	return nil
}

// systemFieldGUID: the GUID of a system field the Record Name Field can name ("system:record_id",
// "system:creation_date", "system:modification_date"), or "" for anything else.
func systemFieldGUID(fd map[string]any, name string) string {
	label := map[string]string{"system:record_id": "Record ID", "system:creation_date": "Creation Date", "system:modification_date": "Modification Date"}[name]
	if label == "" {
		return ""
	}
	sections, _ := fd["sections"].([]any)
	if len(sections) == 0 {
		return ""
	}
	for _, f := range sections[len(sections)-1].(map[string]any)["fields"].([]any) {
		if fm := f.(map[string]any); fm["label"] == label {
			return fm["guid"].(string)
		}
	}
	return ""
}

func fieldRequired(fd map[string]any, guid string) bool {
	f := fieldByGUID(fd, guid)
	return f != nil && f["is_required"] == 1
}

// buildFormData is the designer's form_data, with the value types it sends (some strings, some numbers).
// Index numbers: the 6 system fields are 0–5 and the form's own fields follow from 6, as in the designer.
func buildFormData(name, stateID string, parentID int, parentGUID string, sortOrder int, sections []AlphaSection) (map[string]any, []AlphaFieldMatch) {
	b := func(v bool) int {
		if v {
			return 1
		}
		return 0
	}
	field := func(index, section int, typeID int, sort, label string, extra map[string]any, props []map[string]any) map[string]any {
		f := map[string]any{
			"index_id": strconv.Itoa(index), "section_id": strconv.Itoa(section), "field_type_id": strconv.Itoa(typeID), "sort_order": sort, "label": label,
			"active": 1, "is_required": 0, "is_searchable": 0, "is_duplicate": 0, "is_quick_view": 0, "is_hidden": 0, "is_readonly": 0,
			"is_clear_on_copy": 0, "is_restricted": 0, "tooltip": "", "guid": newID(), "reference_tag": "", "external_id": "",
			"designer_restriction": "0", "is_ds_field": false, "is_ds_locked": false, "is_ds_lock_bypassed": false,
			"field_options": []any{}, "special_properties": props, "field_filters": []any{},
		}
		for k, v := range extra {
			f[k] = v
		}
		return f
	}
	section := func(index int, name string, sort any, folded int, fields []any) map[string]any {
		return map[string]any{
			"index_id": strconv.Itoa(index), "form_id": "", "name": name, "sort_order": sort, "start_folded": folded, "is_hidden": 0,
			"is_visible_in_mobile": 0, "active": 1, "display_style": "1", "reference_tag": "", "external_id": "",
			"designer_restriction": "0", "is_registration": "", "guid": newID(), "fields": fields,
		}
	}

	matches := []AlphaFieldMatch{}
	out := []any{}
	index, optionIndex, first := 6, 1, true
	for si, s := range sections {
		sectionIndex := si + 1
		fields := []any{}
		for _, f := range s.Fields {
			props := []map[string]any{}
			if f.Type == 1 {
				props = textProps(index)
			}
			holds := alphaHoldsValue(f.Type)
			dupe := f.Duplicate && !(parentID > 0 && tier2NoDuplicate[f.Type])
			flags := map[string]any{"is_required": b(f.Required), "is_duplicate": b(dupe), "is_searchable": b(holds), "is_quick_view": b(first && holds)}
			if st := f.Settings; st != nil {
				flags["is_searchable"], flags["is_quick_view"], flags["is_hidden"], flags["is_readonly"] = b(st.Searchable && holds), b(st.QuickView && holds), b(st.Hidden), b(st.ReadOnly)
				flags["is_clear_on_copy"], flags["is_restricted"] = b(st.ClearOnCopy), b(st.Restricted)
				flags["tooltip"], flags["reference_tag"], flags["external_id"] = st.Tooltip, st.ReferenceTag, st.ExternalID
			}
			match := AlphaFieldMatch{Label: f.Label, Section: s.Name, Type: f.Type, Index: index, RequireParts: f.Required && f.Type == 69, Props: f.Props}
			// "row.column", the column in two digits, as the designer writes it (section.js _calculateSortOrder).
			x := field(index, sectionIndex, f.Type, fmt.Sprintf("%d.%02d", f.Row, f.Col), f.Label, flags, applyProps(props, match))
			if f.GUID != "" {
				x["guid"] = f.GUID
			}
			if holds {
				first = false
			}
			opts := []any{}
			for oi, o := range f.Options {
				opts = append(opts, map[string]any{"index_id": strconv.Itoa(optionIndex), "field_id": strconv.Itoa(index), "value": o, "sort_order": oi, "external_id": nil})
				optionIndex++
			}
			x["field_options"] = opts
			fields = append(fields, x)
			match.GUID = x["guid"].(string)
			matches = append(matches, match)
			index++
		}
		out = append(out, section(sectionIndex, s.Name, strconv.Itoa(si), 0, fields))
	}

	system := []struct {
		typeID int
		label  string
	}{{36, "Record ID"}, {34, "Modification Date"}, {35, "Modified By"}, {34, "Creation Date"}, {35, "Created By"}, {95, "Assigned Programs"}}
	sysFields := []any{}
	recordIDGUID := ""
	systemIndex := len(sections) + 1
	for i, s := range system {
		x := field(i, systemIndex, s.typeID, fmt.Sprintf("0.%02d", i), s.label, nil,
			[]map[string]any{{"field_id": strconv.Itoa(i), "type": "restricted_description", "value": ""}})
		if i == 0 {
			recordIDGUID = x["guid"].(string)
		}
		sysFields = append(sysFields, x)
	}
	out = append(out, section(systemIndex, "System Fields", len(sections), 1, sysFields))

	return map[string]any{
		"id": "", "parent_id": strconv.Itoa(parentID), "name": name, "description": "", "active": "1", "is_bulk": 0, "restricted": "0",
		"sort_order": strconv.Itoa(sortOrder), "state_id": stateID, "is_qv_expanded": 0, "reference_tag": "", "is_hidden": 0,
		"use_linked_search": 1, "can_copy": 0, "form_logic_enabled": 0, "aff_type": "", "record_limit": 0, "guest_access": "0",
		"hide_from_docfolder": 0, "program_assignment_type": "0", "record_name_field_guid": recordIDGUID, "is_reporting_data_source": 0,
		"designer_restriction": "0", "external_id": "", "manually_mapped": "0", "max_fields": "0", "guid": newID(), "parent_guid": parentGUID,
		"allow_draft_records": 0, "is_visible_in_mobile": 0, "exclude_from_ai_snapshot": 0,
		"sections": out,
		"rules":    []any{},
	}, matches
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
