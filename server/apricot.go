package main

// Thin client for the Bonterra v1 Apricot API. Tokens and secrets never reach the browser.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	reUnknownType  = regexp.MustCompile(`(?i)Unknown file type`)
	reNotAllowed   = regexp.MustCompile(`(?i)File type (\S+) not allowed`)
	reAttachReq    = regexp.MustCompile(`(?i)attachment is requi`)
	reLocked       = regexp.MustCompile(`(?i)Field is locked`)
	reHidden       = regexp.MustCompile(`(?i)Field is hidden`)
	reParentID     = regexp.MustCompile(`(?i)Invalid Parent ID`)
	reFileTypeWord = regexp.MustCompile(`(?i)file type`)
)

// friendlyMessage turns raw API errors into sentences a non-technical admin can act on.
func friendlyMessage(status int, detail string) string {
	d := detail
	if reUnknownType.MatchString(d) {
		return "Apricot doesn't recognise this file type, or the file extension doesn't match its contents."
	}
	if m := reNotAllowed.FindStringSubmatch(d); m != nil {
		return fmt.Sprintf("Your Apricot organization doesn't accept this type of file (%s).", m[1])
	}
	if reAttachReq.MatchString(d) {
		return "A required file field on this record is empty. Apricot doesn't accept uploads to this record until that field has a file."
	}
	if reLocked.MatchString(d) {
		return "Apricot blocked the change because a locked field on this record has a value."
	}
	if reHidden.MatchString(d) {
		return "Apricot blocked the change because of a hidden field on this record."
	}
	if reParentID.MatchString(d) {
		return "Apricot can't find the parent record of this record."
	}
	switch status {
	case 401:
		return "Apricot didn't accept these credentials. Check the Client ID and Client Secret."
	case 403:
		return "The Apricot user behind these credentials doesn't have permission for this. Check their access in Apricot."
	case 404:
		return "Not found, or the Apricot user behind these credentials can't see it."
	case 413:
		return "This file is larger than the 10 MB upload limit of the Apricot API."
	case 429:
		return "Apricot is receiving too many requests. Wait a few minutes and try again."
	case 502, 503, 504:
		return "Apricot is taking too long to respond. Wait a few minutes and try again."
	case 0:
		return "Can't reach Apricot. Check your internet connection."
	}
	if d != "" {
		return "Message from Apricot: " + d
	}
	return fmt.Sprintf("Apricot returned an unexpected error (%d).", status)
}

func readErrorBody(res *http.Response) string {
	b, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
	return errorDetail(b)
}

// errorProblems reads every entry of {"errors": [{detail, code, meta: {field_id}}]}.
func errorProblems(b []byte) []APIProblem {
	var j struct {
		Errors []struct {
			Detail string `json:"detail"`
			Title  string `json:"title"`
			Code   string `json:"code"`
			Meta   struct {
				FieldID json.Number `json:"field_id"`
			} `json:"meta"`
		} `json:"errors"`
	}
	if json.Unmarshal(b, &j) != nil {
		return nil
	}
	var out []APIProblem
	for _, e := range j.Errors {
		d := e.Detail
		if d == "" {
			d = e.Title
		}
		out = append(out, APIProblem{FieldID: toInt(e.Meta.FieldID), Detail: d, Code: e.Code})
	}
	return out
}

func errorDetail(b []byte) string {
	text := string(b)
	var j map[string]any
	if json.Unmarshal(b, &j) == nil {
		if errs, ok := j["errors"].([]any); ok && len(errs) > 0 {
			if e, ok := errs[0].(map[string]any); ok {
				for _, k := range []string{"detail", "title"} {
					if s := stringify(e[k]); s != "" {
						return s
					}
				}
			}
		}
		for _, k := range []string{"message", "error_description", "error"} {
			if s := stringify(j[k]); s != "" {
				return s
			}
		}
		return text
	}
	if len(text) > 300 {
		text = text[:300]
	}
	return text
}

var httpClient = &http.Client{Timeout: 3 * time.Minute, Transport: loggedTransport{http.DefaultTransport}}

type tokenEntry struct {
	token     string
	expiresAt time.Time
}

var (
	tokenMu    sync.Mutex
	tokenCache = map[string]tokenEntry{}
)

func fetchToken(clientID, clientSecret string) (string, int, error) {
	body, _ := json.Marshal(map[string]string{
		"grant_type": "client_credentials", "client_id": clientID, "client_secret": clientSecret, "audience": audience,
	})
	res, err := httpClient.Post(tokenURL(), "application/json", bytes.NewReader(body))
	if err != nil {
		return "", 0, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, "")}
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		detail := readErrorBody(res)
		status := res.StatusCode
		if status == 403 || status == 400 {
			status = 401
		}
		return "", 0, &ApricotError{Status: res.StatusCode, Detail: detail, Msg: friendlyMessage(status, "")}
	}
	var j struct {
		AccessToken string      `json:"access_token"`
		ExpiresIn   json.Number `json:"expires_in"`
	}
	dec := json.NewDecoder(res.Body)
	dec.UseNumber()
	if err := dec.Decode(&j); err != nil || j.AccessToken == "" {
		return "", 0, &ApricotError{Status: 500, Detail: "no access_token", Msg: "Apricot didn't send an access token."}
	}
	exp, _ := j.ExpiresIn.Int64()
	if exp <= 0 {
		exp = 3600
	}
	return j.AccessToken, int(exp), nil
}

func attrsOf(resource any) map[string]any {
	r, _ := resource.(map[string]any)
	if r == nil {
		return map[string]any{}
	}
	switch a := r["attributes"].(type) {
	case map[string]any:
		return a
	case []any:
		if len(a) > 0 {
			if m, ok := a[0].(map[string]any); ok {
				return m
			}
		}
	}
	return map[string]any{}
}

func dataArray(body any) []any {
	m, _ := body.(map[string]any)
	if d, ok := m["data"].([]any); ok {
		return d
	}
	return nil
}

func firstResource(body any) any {
	m, _ := body.(map[string]any)
	switch d := m["data"].(type) {
	case []any:
		if len(d) > 0 {
			return d[0]
		}
		return nil
	default:
		return d
	}
}

func resourceID(resource any) int {
	r, _ := resource.(map[string]any)
	return toInt(r["id"])
}

// attachedFile is the file in an attachment field, from a single-record GET.
// Apricot returns field_<id>_name and _size (an empty field has name ""). The list endpoint
// leaves these keys out, so always read a single record for this.
func attachedFile(attributes map[string]any, fieldID int) *AttachedFile {
	if attributes == nil {
		return nil
	}
	if name, ok := attributes[fmt.Sprintf("field_%d_name", fieldID)].(string); ok && strings.TrimSpace(name) != "" {
		f := &AttachedFile{Filename: name}
		if size, ok := toInt64(attributes[fmt.Sprintf("field_%d_size", fieldID)]); ok {
			f.Size = &size
		}
		return f
	}
	switch v := attributes[fmt.Sprintf("field_%d", fieldID)].(type) {
	case string:
		if strings.TrimSpace(v) != "" {
			return &AttachedFile{Filename: v}
		}
	case map[string]any:
		for _, k := range []string{"filename", "name", "file_name", "original_name"} {
			if s := stringify(v[k]); s != "" {
				f := &AttachedFile{Filename: s}
				if size, ok := toInt64(v["size"]); ok {
					f.Size = &size
				}
				return f
			}
		}
	}
	return nil
}

type record struct {
	ID         int
	Attributes map[string]any
}

type fieldsEntry struct {
	at     time.Time
	fields []FieldInfo
}

type ApricotClient struct {
	cacheKey, clientID, clientSecret string

	mu           sync.Mutex
	fieldCache   map[int]fieldsEntry
	parentLabels map[int]*parentLabel
}

type parentLabel struct {
	once  sync.Once
	label string
	ok    bool
}

func newApricotClient(cacheKey, clientID, clientSecret string) *ApricotClient {
	return &ApricotClient{cacheKey: cacheKey, clientID: clientID, clientSecret: clientSecret, fieldCache: map[int]fieldsEntry{}, parentLabels: map[int]*parentLabel{}}
}

func (c *ApricotClient) token(force bool) (string, error) {
	tokenMu.Lock()
	hit, ok := tokenCache[c.cacheKey]
	tokenMu.Unlock()
	if !force && ok && time.Until(hit.expiresAt) > time.Minute {
		return hit.token, nil
	}
	tok, exp, err := fetchToken(c.clientID, c.clientSecret)
	if err != nil {
		return "", err
	}
	tokenMu.Lock()
	tokenCache[c.cacheKey] = tokenEntry{token: tok, expiresAt: time.Now().Add(time.Duration(exp) * time.Second)}
	tokenMu.Unlock()
	return tok, nil
}

type requestOpts struct {
	query   url.Values
	json    any
	form    func() (io.Reader, string) // a fresh body for each attempt, and its content type
	retries int
	// once: never send the request a second time once Apricot may have acted on it (record creates).
	// Only a 401 (token refresh) and a 429 (too many requests) are tried again, because Apricot
	// didn't act on those.
	once bool
}

// request does one API call, refreshing the token once on 401 and retrying transient failures.
func (c *ApricotClient) request(method, path string, opts requestOpts) (any, error) {
	u := apiBase() + "/v1/apricot" + path
	if len(opts.query) > 0 {
		u += "?" + opts.query.Encode()
	}
	maxRetries := 3
	if opts.retries > 0 {
		maxRetries = opts.retries
	}
	refreshed := false
	for attempt := 0; ; attempt++ {
		tok, err := c.token(false)
		if err != nil {
			return nil, err
		}
		var body io.Reader
		contentType := ""
		if opts.json != nil {
			b, _ := json.Marshal(opts.json)
			body, contentType = bytes.NewReader(b), "application/json"
		} else if opts.form != nil {
			body, contentType = opts.form()
		}
		req, err := http.NewRequest(method, u, body)
		if err != nil {
			return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, "")}
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		if contentType != "" {
			req.Header.Set("Content-Type", contentType)
		}
		res, err := httpClient.Do(req)
		if err != nil {
			if opts.once {
				return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, ""), Sent: true}
			}
			if attempt < maxRetries {
				time.Sleep(time.Second << attempt)
				continue
			}
			return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, "")}
		}
		if res.StatusCode == 401 && !refreshed {
			res.Body.Close()
			refreshed = true
			if _, err := c.token(true); err != nil {
				return nil, err
			}
			continue
		}
		transient := res.StatusCode == 429 || res.StatusCode == 502 || res.StatusCode == 503 || res.StatusCode == 504
		if transient && attempt < maxRetries && (!opts.once || res.StatusCode == 429) {
			res.Body.Close()
			time.Sleep(time.Second << attempt)
			continue
		}
		if res.StatusCode < 200 || res.StatusCode > 299 {
			b, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
			res.Body.Close()
			detail := errorDetail(b)
			return nil, &ApricotError{Status: res.StatusCode, Detail: detail, Msg: friendlyMessage(res.StatusCode, detail), Problems: errorProblems(b), Sent: res.StatusCode != 429}
		}
		b, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil {
			if opts.once {
				return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, ""), Sent: true}
			}
			if attempt < maxRetries {
				time.Sleep(time.Second << attempt)
				continue
			}
			return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, "")}
		}
		if len(bytes.TrimSpace(b)) == 0 {
			return map[string]any{}, nil
		}
		var out any
		dec := json.NewDecoder(bytes.NewReader(b))
		dec.UseNumber()
		if err := dec.Decode(&out); err != nil {
			return nil, &ApricotError{Status: 500, Detail: err.Error(), Msg: "Apricot sent a reply the toolkit can't read."}
		}
		return out, nil
	}
}

// fieldList is every field of a form, in one request. A form's fields are a short list, and Apricot
// sends them all at once whatever paging is asked for (seen 2026-12-22), so they're never paged.
func (c *ApricotClient) fieldList(formID string) ([]any, error) {
	body, err := c.request("GET", "/forms/"+formID+"/fields", requestOpts{})
	if err != nil {
		return nil, err
	}
	return dataArray(body), nil
}

// listAll walks a paginated list endpoint. If paging is rejected, it makes one plain call.
func (c *ApricotClient) listAll(path string, query url.Values) ([]any, error) {
	const size = 100
	var out []any
	seen := map[int]bool{}
	for page := 1; page <= 100; page++ {
		q := url.Values{}
		for k, v := range query {
			q[k] = v
		}
		q.Set("page[size]", strconv.Itoa(size))
		q.Set("page[number]", strconv.Itoa(page))
		body, err := c.request("GET", path, requestOpts{query: q})
		if err != nil {
			if ae, ok := err.(*ApricotError); ok && page == 1 && ae.Status == 400 {
				body, err = c.request("GET", path, requestOpts{query: query})
				if err != nil {
					return nil, err
				}
				return dataArray(body), nil
			}
			return nil, err
		}
		data := dataArray(body)
		fresh := 0
		for _, d := range data {
			if id := resourceID(d); id != 0 {
				if seen[id] {
					continue
				}
				seen[id] = true
			}
			out = append(out, d)
			fresh++
		}
		meta, _ := body.(map[string]any)["meta"].(map[string]any)
		totalPages := 0
		for _, k := range []string{"total-pages", "total_pages", "totalPages"} {
			if v, ok := meta[k]; ok {
				totalPages = toInt(v)
				break
			}
		}
		// Some lists ignore paging and send everything each time (a form's fields, seen 2026-12-22: 151
		// fields for page[size]=100, the same for every page[number]). More than was asked for, or a page
		// with nothing new, means that: stop, or the same list is read 100 times.
		if len(data) < size || len(data) > size || fresh == 0 || (totalPages > 0 && page >= totalPages) {
			break
		}
	}
	return out, nil
}

func (c *ApricotClient) userInfo() (orgID *string, label *string, err error) {
	body, err := c.request("GET", "/users/info", requestOpts{})
	if err != nil {
		return nil, nil, err
	}
	a := attrsOf(firstResource(body))
	first := stringify(a["name_first"])
	if first == "" {
		first = stringify(a["first_name"])
	}
	last := stringify(a["name_last"])
	if last == "" {
		last = stringify(a["last_name"])
	}
	name := strings.TrimSpace(strings.Join(nonEmpty(first, last), " "))
	if v := a["org_id"]; v != nil {
		orgID = ptr(stringify(v))
	}
	for _, s := range []string{name, stringify(a["username"]), stringify(a["email"])} {
		if s != "" {
			label = ptr(s)
			break
		}
	}
	return orgID, label, nil
}

func nonEmpty(vals ...string) []string {
	var out []string
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			out = append(out, v)
		}
	}
	return out
}

func (c *ApricotClient) forms() ([]FormSummary, error) {
	data, err := c.listAll("/forms", nil)
	if err != nil {
		return nil, err
	}
	out := []FormSummary{}
	for _, f := range data {
		a := attrsOf(f)
		// Like `a.active ?? a.is_active ?? 1`: only a real 0 or false hides a form.
		active := a["active"]
		if active == nil {
			active = a["is_active"]
		}
		if isZeroOrFalse(active) {
			continue
		}
		id := resourceID(f)
		name := stringify(a["name"])
		if name == "" {
			name = stringify(a["label"])
		}
		if name == "" {
			name = fmt.Sprintf("Form %d", id)
		}
		out = append(out, FormSummary{ID: id, Name: name, ParentFormID: toInt(a["parent_id"])})
	}
	sort.SliceStable(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out, nil
}

func isZeroOrFalse(v any) bool {
	switch x := v.(type) {
	case bool:
		return !x
	case json.Number:
		f, err := x.Float64()
		return err == nil && f == 0
	case float64:
		return x == 0
	}
	return false
}

func flag(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case string:
		return x == "1" || x == "true"
	default:
		return toInt(v) == 1
	}
}

func (c *ApricotClient) fields(formID int) ([]FieldInfo, error) {
	c.mu.Lock()
	hit, ok := c.fieldCache[formID]
	c.mu.Unlock()
	if ok && time.Since(hit.at) < 5*time.Minute {
		return hit.fields, nil
	}
	data, err := c.fieldList(strconv.Itoa(formID))
	if err != nil {
		return nil, err
	}
	fields := []FieldInfo{}
	seen := map[int]bool{}
	for _, f := range data {
		a := attrsOf(f)
		id := resourceID(f)
		label := plainLabel(stringify(a["label"]))
		if label == "" {
			label = fmt.Sprintf("Field %d", id)
		}
		typeID := toInt(a["field_type_id"])
		if typeID == 0 {
			typeID = toInt(a["field_type"])
		}
		req := a["is_required"]
		if req == nil {
			req = a["required"]
		}
		active := true
		if v, has := a["active"]; has && v != nil {
			active = flag(v)
		}
		var section *int
		if v := a["section_id"]; v != nil {
			section = ptr(toInt(v))
		}
		orderV := a["sort_order"]
		if orderV == nil {
			orderV = a["order"]
		}
		order := toInt(orderV)
		info := FieldInfo{ID: id, Label: label, TypeID: typeID, Required: flag(req), Active: active, Hidden: flag(a["is_hidden"]), Readonly: flag(a["is_readonly"]), SectionID: section, Order: order,
			DuplicateCheck: flag(a["is_duplicate"]), Options: fieldOptions(a["field_options"]), Props: fieldProps(a["field_properties"])}
		info.Secure = info.Props["secure_field"] == "1"
		info.Kind, info.CantFill = fieldKind(info)
		info.Parts = partsOf(info)
		// The fields endpoint ignores paging and can send the same field on every page.
		if !seen[id] {
			seen[id] = true
			fields = append(fields, info)
		}
	}
	c.mu.Lock()
	c.fieldCache[formID] = fieldsEntry{at: time.Now(), fields: fields}
	c.mu.Unlock()
	return fields, nil
}

var reTag = regexp.MustCompile(`<[^>]*>`)

// plainLabel: label fields on a form can hold HTML (a whole table, for example). Show plain text.
func plainLabel(s string) string {
	if !strings.Contains(s, "<") {
		return s
	}
	s = html.UnescapeString(reTag.ReplaceAllString(s, " "))
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 80 {
		s = string(r[:79]) + "…"
	}
	return s
}

// forgetFields makes the next fields() call read the form again.
func (c *ApricotClient) forgetFields(formID int) {
	c.mu.Lock()
	delete(c.fieldCache, formID)
	c.mu.Unlock()
}

// fieldOptions reads field_options: [{id, value, sort_order}], in sort order.
func fieldOptions(v any) []FieldOption {
	list, _ := v.([]any)
	type sorted struct {
		o     FieldOption
		order int
	}
	var tmp []sorted
	for _, x := range list {
		m, _ := x.(map[string]any)
		if m == nil {
			continue
		}
		val := stringify(m["value"])
		if val == "" {
			continue
		}
		tmp = append(tmp, sorted{FieldOption{ID: toInt(m["id"]), Value: val}, toInt(m["sort_order"])})
	}
	sort.SliceStable(tmp, func(i, j int) bool { return tmp[i].order < tmp[j].order })
	out := []FieldOption{}
	for _, t := range tmp {
		out = append(out, t.o)
	}
	return out
}

// fieldProps reads field_properties: [{type, value}] into a map. Empty values are left out.
func fieldProps(v any) map[string]string {
	out := map[string]string{}
	list, _ := v.([]any)
	for _, x := range list {
		m, _ := x.(map[string]any)
		if m == nil {
			continue
		}
		if k, val := stringify(m["type"]), stringify(m["value"]); k != "" && val != "" && k != "restricted_description" {
			out[k] = val
		}
	}
	return out
}

// getRecord returns the record, or nil if it does not exist or this user cannot see it.
func (c *ApricotClient) getRecord(recordID int) (*record, error) {
	body, err := c.request("GET", fmt.Sprintf("/records/%d", recordID), requestOpts{})
	if err != nil {
		if ae, ok := err.(*ApricotError); ok && ae.Status == 404 {
			return nil, nil
		}
		return nil, err
	}
	r := firstResource(body)
	if r == nil {
		return nil, nil
	}
	return &record{ID: resourceID(r), Attributes: attrsOf(r)}, nil
}

type criterion struct{ key, value, kind string }

// findByFields returns records on a form matching every (key, value) pair. The API filters
// combine with AND. Results are re-checked here, because the API silently ignores filters
// on keys it does not know.
func (c *ApricotClient) findByFields(formID int, criteria []criterion) ([]record, error) {
	q := url.Values{}
	q.Set("form_id", strconv.Itoa(formID))
	q.Set("page[size]", "25")
	q.Set("page[number]", "1")
	for _, cr := range criteria {
		q.Set("filter["+cr.key+"]", cr.value)
	}
	body, err := c.request("GET", "/records", requestOpts{query: q})
	if err != nil {
		return nil, err
	}
	var out []record
	for _, r := range dataArray(body) {
		rec := record{ID: resourceID(r), Attributes: attrsOf(r)}
		match := true
		for _, cr := range criteria {
			if !sameValue(rec.Attributes[cr.key], cr.value, cr.kind) {
				match = false
				break
			}
		}
		if match {
			out = append(out, rec)
		}
	}
	return out, nil
}

// recordLabel is a short human label for a record, for example "Jane Doe".
func recordLabel(fields []FieldInfo, attributes map[string]any, id int) string {
	sorted := make([]FieldInfo, 0, len(fields))
	for _, f := range fields {
		if f.Active {
			sorted = append(sorted, f)
		}
	}
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Order < sorted[j].Order })
	for _, f := range sorted {
		if f.TypeID == fieldTypeName {
			n := strings.Join(nonEmpty(stringify(attributes[fmt.Sprintf("field_%d_first", f.ID)]), stringify(attributes[fmt.Sprintf("field_%d_last", f.ID)])), " ")
			if n != "" {
				return n
			}
			break
		}
	}
	for _, f := range sorted {
		if !isIdentifierCandidate(f) {
			continue
		}
		if v := strings.TrimSpace(stringify(attributes[fmt.Sprintf("field_%d", f.ID)])); v != "" {
			if r := []rune(v); len(r) > 60 {
				v = string(r[:60])
			}
			return v
		}
	}
	return fmt.Sprintf("Record %d", id)
}

// parentLabelFor is the label of a Tier 1 parent record (for example the person), cached.
func (c *ApricotClient) parentLabelFor(parentID int) (string, bool) {
	c.mu.Lock()
	p, ok := c.parentLabels[parentID]
	if !ok {
		p = &parentLabel{}
		c.parentLabels[parentID] = p
	}
	c.mu.Unlock()
	p.once.Do(func() {
		parent, err := c.getRecord(parentID)
		if err != nil || parent == nil {
			return
		}
		fields, _ := c.fields(toInt(parent.Attributes["form_id"]))
		p.label, p.ok = recordLabel(fields, parent.Attributes, parentID), true
	})
	return p.label, p.ok
}

// describe is what the user sees for a record: "Jane Doe", or "Jane Doe · 2022-04-21" for Tier 2 records.
func (c *ApricotClient) describe(fields []FieldInfo, rec record, fileFieldIDs []int) RecordMatch {
	label := recordLabel(fields, rec.Attributes, rec.ID)
	if parentID := toInt(rec.Attributes["parent_id"]); parentID > 0 {
		if parent, ok := c.parentLabelFor(parentID); ok && parent != "" {
			if strings.HasPrefix(label, "Record ") {
				label = parent
			} else {
				label = parent + " · " + label
			}
		}
	}
	files := map[string]*AttachedFile{}
	for _, id := range fileFieldIDs {
		files[strconv.Itoa(id)] = attachedFile(rec.Attributes, id)
	}
	return RecordMatch{ID: rec.ID, Label: label, Files: files}
}

var extraMimeTypes = map[string]string{
	"pdf": "application/pdf", "doc": "application/msword", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"xls": "application/vnd.ms-excel", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"ppt": "application/vnd.ms-powerpoint", "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	"csv": "text/csv", "txt": "text/plain", "rtf": "application/rtf", "odt": "application/vnd.oasis.opendocument.text",
	"ods": "application/vnd.oasis.opendocument.spreadsheet", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
	"gif": "image/gif", "bmp": "image/bmp", "tif": "image/tiff", "tiff": "image/tiff", "webp": "image/webp", "heic": "image/heic",
	"zip": "application/zip",
}

func contentTypeFor(name string, data []byte) string {
	ext := fileExtension(name)
	if t, ok := extraMimeTypes[ext]; ok {
		return t
	}
	if t := mime.TypeByExtension("." + ext); t != "" {
		return t
	}
	return http.DetectContentType(data)
}

// uploadAttachment uploads one file into an attachment field on an existing record.
// The multipart part MUST be named field_<id>. Any other name returns 200 but attaches nothing.
func (c *ApricotClient) uploadAttachment(recordID, fieldID int, data []byte, filename string) error {
	ctype := contentTypeFor(filename, data)
	_, err := c.request("POST", fmt.Sprintf("/records/%d/attachment/%d", recordID, fieldID), requestOpts{
		retries: 2,
		form: func() (io.Reader, string) {
			var buf bytes.Buffer
			w := multipart.NewWriter(&buf)
			h := make(textproto.MIMEHeader)
			h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="field_%d"; filename="%s"`, fieldID, escapeQuotes(filename)))
			h.Set("Content-Type", ctype)
			part, _ := w.CreatePart(h)
			_, _ = part.Write(data)
			_ = w.Close()
			return &buf, w.FormDataContentType()
		},
	})
	return err
}

func escapeQuotes(s string) string { return strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s) }

// recordsPage is one page of a form's records (a list request, with filters such as
// "filter[creation_time][start]"). The list gives each file field's name, size and date added
// (verified 2026-12-17), so downloads need no request per record. total is Apricot's count.
func (c *ApricotClient) recordsPage(formID int, filters url.Values, page, size int) ([]record, int, error) {
	q := url.Values{}
	for k, v := range filters {
		q[k] = v
	}
	q.Set("form_id", strconv.Itoa(formID))
	q.Set("page[size]", strconv.Itoa(size))
	q.Set("page[number]", strconv.Itoa(page))
	body, err := c.request("GET", "/records", requestOpts{query: q})
	if err != nil {
		return nil, 0, err
	}
	out := []record{}
	for _, r := range dataArray(body) {
		out = append(out, record{ID: resourceID(r), Attributes: attrsOf(r)})
	}
	total := 0
	if m, ok := body.(map[string]any); ok {
		if meta, ok := m["meta"].(map[string]any); ok {
			total = toInt(meta["count"])
		}
	}
	return out, total, nil
}

// downloadClient has no overall time limit (a big file on a slow line takes a while), only one for the
// answer to start.
var downloadClient = &http.Client{Transport: &http.Transport{
	Proxy:                 http.ProxyFromEnvironment,
	ResponseHeaderTimeout: 2 * time.Minute,
	IdleConnTimeout:       90 * time.Second,
	MaxIdleConnsPerHost:   8,
}}

// downloadAttachment opens the file in a record's file field (verified 2026-12-17:
// GET /records/{id}/attachment/{field} returns the file's own bytes). The caller closes the body.
// An empty field, or a file removed since, is an ApricotError with Status 404.
func (c *ApricotClient) downloadAttachment(recordID, fieldID int) (io.ReadCloser, error) {
	u := fmt.Sprintf("%s/v1/apricot/records/%d/attachment/%d", apiBase(), recordID, fieldID)
	refreshed := false
	for attempt := 0; ; attempt++ {
		tok, err := c.token(false)
		if err != nil {
			return nil, err
		}
		req, err := http.NewRequest("GET", u, nil)
		if err != nil {
			return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, "")}
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		res, err := downloadClient.Do(req)
		if err != nil {
			if attempt < 2 {
				time.Sleep(time.Second << attempt)
				continue
			}
			return nil, &ApricotError{Status: 0, Detail: err.Error(), Msg: friendlyMessage(0, "")}
		}
		if res.StatusCode == 401 && !refreshed {
			res.Body.Close()
			refreshed = true
			if _, err := c.token(true); err != nil {
				return nil, err
			}
			continue
		}
		transient := res.StatusCode == 429 || res.StatusCode == 502 || res.StatusCode == 503 || res.StatusCode == 504
		if transient && attempt < 3 {
			res.Body.Close()
			time.Sleep(time.Second << attempt)
			continue
		}
		if res.StatusCode < 200 || res.StatusCode > 299 {
			b, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
			res.Body.Close()
			detail := errorDetail(b)
			return nil, &ApricotError{Status: res.StatusCode, Detail: detail, Msg: friendlyMessage(res.StatusCode, detail)}
		}
		return res.Body, nil
	}
}
