package main

// ALPHA: reading Penelope document templates for the Penelope to Apricot form migration.
//
// Penelope has no API for document templates. The toolkit reads the document builder's own pages
// (/documentControl) with the admin's signed-in session: they paste the Cookie header of a request to
// Penelope, which stays in this process's memory only and is never saved. Only the read-only screens in
// penelopeReadActions are ever requested: some of the builder's links delete or save when opened.
//
// A read document is kept (penelope_documents) so it can be translated again without Penelope. The
// translation itself happens in the page (src/web/pages/penelope/translate.ts), which saves the
// designs it makes through the Forms (Alpha) design store and records them here.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// penelopeReadActions are the builder screens the toolkit may open. Nothing else is ever requested.
var penelopeReadActions = map[string]bool{
	"ajaxSearchDocList": true, "viewDoc": true, "ajaxDocRevTimeList": true, "editDoc": true, "editDocRev": true,
	"tabDocRevComponent": true, "ajaxPartContents": true, "editPart": true, "editSubDoc": true,
	"tabDocRevSig": true, "tabDocRevStageRules": true, "viewCondition": true, "viewQuesListGroup": true,
	"viewScore": true, "editScoreAndQuesAssoc": true, "ajaxDataQueryInputTable": true,
}

// penelopeTabs are loaded by the document page with a POST and an empty body; Penelope refuses them
// unless the Referer is that document's page.
var penelopeTabs = map[string]bool{
	"ajaxSearchDocList": true, "ajaxDocRevTimeList": true, "tabDocRevComponent": true, "ajaxPartContents": true,
	"tabDocRevSig": true, "tabDocRevStageRules": true, "ajaxDataQueryInputTable": true,
}

// ErrPenelopeSignedOut: the session ended. The page asks for a fresh Cookie header.
var errPenelopeSignedOut = &HTTPError{Status: 401, Msg: "Penelope signed this session out. Copy a fresh Cookie header from Penelope."}

type penelopeSession struct {
	Site   string
	cookie string
	docs   map[int]PenelopeDocInfo
}

var (
	penelopeMu  sync.Mutex
	penelopeNow *penelopeSession
	// At most this many requests to Penelope at a time, across all reads.
	penelopeSlots = make(chan struct{}, 4)
	penelopeHTTP  = &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
)

func currentPenelope() (*penelopeSession, error) {
	penelopeMu.Lock()
	defer penelopeMu.Unlock()
	if penelopeNow == nil {
		return nil, errPenelopeSignedOut
	}
	return penelopeNow, nil
}

// penelopeBaseOK: https only. The cookie only ever goes to the address the admin typed. Tests replace it.
var penelopeBaseOK = func(u *url.URL) bool { return u.Scheme == "https" && u.Host != "" }

func validPenelopeSite(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw != "" && !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || !penelopeBaseOK(u) {
		return "", httpErr(400, "Type Penelope's address as it shows in the browser, for example https://yourorg.athena-ca.com.")
	}
	return u.Scheme + "://" + u.Host, nil
}

// get opens one read-only builder screen. query starts with the actionType's value ("viewDoc&kDocMastID=1").
// mast is the document whose page the request comes from (for the Referer), or 0.
func (s *penelopeSession) get(query string, mast int) (string, error) {
	action := query
	if i := strings.IndexByte(query, '&'); i >= 0 {
		action = query[:i]
	}
	if !penelopeReadActions[action] {
		return "", fmt.Errorf("the toolkit doesn't open Penelope's %q screen", action)
	}
	full := s.Site + "/documentControl?actionType=" + query + "&componentSecurity="
	var req *http.Request
	var err error
	if penelopeTabs[action] {
		req, err = http.NewRequest("POST", full, strings.NewReader("&"))
		if req != nil {
			req.Header.Set("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
			req.Header.Set("Origin", s.Site)
		}
	} else {
		req, err = http.NewRequest("GET", full, nil)
	}
	if err != nil {
		return "", err
	}
	if action == "ajaxSearchDocList" {
		req, _ = http.NewRequest("POST", full, strings.NewReader("kdocclassid=-2147483648&kdocud1id=&kdocud2id=&activeOnly=yes&"))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
		req.Header.Set("Origin", s.Site)
		req.Header.Set("Referer", s.Site+"/documentControl?actionType=viewDocList")
	}
	req.Header.Set("Cookie", s.cookie)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Apricot Admin Toolkit alpha)")
	if mast > 0 {
		req.Header.Set("Referer", fmt.Sprintf("%s/documentControl?actionType=viewDoc&kDocMastID=%d", s.Site, mast))
	}
	penelopeSlots <- struct{}{}
	defer func() { <-penelopeSlots }()
	var res *http.Response
	for attempt := 0; ; attempt++ {
		res, err = penelopeHTTP.Do(req)
		if err == nil || attempt >= 2 {
			break
		}
		time.Sleep(time.Duration(attempt+1) * time.Second)
		if req.GetBody != nil {
			req.Body, _ = req.GetBody()
		}
	}
	if err != nil {
		return "", httpErr(502, "Can't reach "+s.Site+".")
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	text := string(b)
	if res.StatusCode >= 300 && res.StatusCode < 400 || res.StatusCode == 401 || res.StatusCode == 403 || looksSignedOut(text) {
		// The session is over: forget it, so the page asks for a fresh cookie.
		penelopeMu.Lock()
		if penelopeNow == s {
			penelopeNow = nil
		}
		penelopeMu.Unlock()
		return "", errPenelopeSignedOut
	}
	if res.StatusCode >= 400 {
		return "", httpErr(502, fmt.Sprintf("Penelope answered %d to the %s screen.", res.StatusCode, action))
	}
	return text, nil
}

func looksSignedOut(page string) bool {
	head := page
	if len(head) > 6000 {
		head = head[:6000]
	}
	return strings.Contains(head, "/sessionTimeout.html") || strings.Contains(head, `name="j_password"`) || strings.Contains(head, `name="password"`) && strings.Contains(head, "login")
}

// signInPenelope keeps the session if the cookie can open the document list.
func signInPenelope(site, cookie string) (*penelopeSession, int, error) {
	base, err := validPenelopeSite(site)
	if err != nil {
		return nil, 0, err
	}
	cookie = strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(cookie), "Cookie:"), "cookie:"))
	if cookie == "" || strings.ContainsAny(cookie, "\r\n") {
		return nil, 0, httpErr(400, "Paste the Cookie header of a request to Penelope, on one line.")
	}
	s := &penelopeSession{Site: base, cookie: cookie}
	page, err := s.get("ajaxSearchDocList", 0)
	if err != nil {
		return nil, 0, err
	}
	docs := parseDocList(page)
	if len(docs) == 0 && !strings.Contains(page, "kDocMastID") {
		return nil, 0, httpErr(400, "That cookie didn't open Penelope's document list. Check that you're signed in with access to Document Set Up, then copy a fresh Cookie header.")
	}
	s.docs = map[int]PenelopeDocInfo{}
	for _, d := range docs {
		s.docs[d.ID] = d
	}
	penelopeMu.Lock()
	penelopeNow = s
	penelopeMu.Unlock()
	return s, len(docs), nil
}

// ── Reading one document ────────────────────────────────────────────────────

// readPenelopeDoc reads a document's revision in use (or its draft when none is in use) from every
// builder screen it needs. Screens that fail are listed in Problems; a signed-out session stops the read.
func readPenelopeDoc(s *penelopeSession, mast int) (*PenelopeDoc, error) {
	d := &PenelopeDoc{ID: mast, Lists: map[int]*PenelopeList{}, Problems: []string{}, Body: []PenelopeElement{}, SubDocs: []PenelopeSubDoc{},
		Signatures: []PenelopeSignature{}, Conditions: []PenelopeCondition{}, Stages: []PenelopeStage{}, Scores: []PenelopeScore{}}
	if info, ok := s.docs[mast]; ok {
		d.Title, d.Class = info.Title, info.Class
	}
	page, err := s.get(fmt.Sprintf("viewDoc&kDocMastID=%d", mast), mast)
	if err != nil {
		return nil, err
	}
	if v := labeledValues(parseHTML(scriptless(page)))["Description"]; v != "" {
		d.Description = v
	}
	rev := 0
	if times, err := s.get(fmt.Sprintf("ajaxDocRevTimeList&kDocMastID=%d&kDocID=-2147483648", mast), mast); err == nil {
		rev = pickRevision(times)
	} else if errors.Is(err, errPenelopeSignedOut) {
		return nil, err
	}
	if rev == 0 {
		rev = draftRevision(page)
	}
	if rev == 0 {
		return nil, httpErr(404, "Penelope shows no revision of this document.")
	}
	d.RevisionID = rev
	problem := func(what string, err error) error {
		if errors.Is(err, errPenelopeSignedOut) {
			return err
		}
		d.Problems = append(d.Problems, what+": "+err.Error())
		return nil
	}

	if ed, err := s.get(fmt.Sprintf("editDoc&kDocMastID=%d", mast), mast); err == nil {
		edr, err2 := s.get(fmt.Sprintf("editDocRev&kDocID=%d", rev), mast)
		if err2 != nil {
			if e := problem("Revision settings", err2); e != nil {
				return nil, e
			}
		}
		applyDocSettings(d, ed, edr)
	} else if e := problem("Document settings", err); e != nil {
		return nil, e
	}

	body, facts, state, err := readTree(s, mast, rev, d)
	if err != nil {
		return nil, err
	}
	d.Body, d.RevisionState = body, state
	d.CompletedFor = facts["Completed for"]
	if v := facts["Client Facing"]; v != "" {
		d.ClientFacing = v == "Yes"
	}

	if sig, err := s.get(fmt.Sprintf("tabDocRevSig&kDocID=%d", rev), mast); err == nil {
		sigs, h, f := parseSignatures(sig)
		if sigs != nil {
			d.Signatures = sigs
		}
		d.SignatureHeader, d.SignatureFooter = h, f
	} else if e := problem("Signatures", err); e != nil {
		return nil, e
	}
	if st, err := s.get(fmt.Sprintf("tabDocRevStageRules&kDocID=%d", rev), mast); err == nil {
		d.Stages = parseStages(st)
	} else if e := problem("Stage rules", err); e != nil {
		return nil, e
	}

	// Conditions, lists and scores the questions point at.
	conds, lists, domains := map[int]bool{}, map[int]bool{}, map[int]bool{}
	var scored []*PenelopeElement
	visitElements(d, func(el *PenelopeElement) {
		if q := el.Question; q != nil {
			for _, c := range q.Conditions {
				conds[c] = true
			}
			if q.ListID > 0 {
				lists[q.ListID] = true
			}
			for _, sc := range q.Scores {
				if sc.DomainID > 0 {
					domains[sc.DomainID] = true
				}
			}
			if len(q.Scores) > 0 {
				scored = append(scored, el)
			}
		}
	})
	for _, id := range sortedKeys(conds) {
		if c, err := s.get(fmt.Sprintf("viewCondition&kDocConditionID=%d", id), mast); err == nil {
			d.Conditions = append(d.Conditions, parseCondition(id, c))
		} else if e := problem("A condition", err); e != nil {
			return nil, e
		}
	}
	for _, id := range sortedKeys(lists) {
		if l, err := s.get(fmt.Sprintf("viewQuesListGroup&kQuesListGroupID=%d", id), mast); err == nil {
			d.Lists[id] = parseList(id, l)
		} else if e := problem("A list's values", err); e != nil {
			return nil, e
		}
	}
	for _, id := range sortedKeys(domains) {
		if sc, err := s.get(fmt.Sprintf("viewScore&kDomainID=%d", id), mast); err == nil {
			d.Scores = append(d.Scores, parseScore(id, sc))
		} else if e := problem("A score", err); e != nil {
			return nil, e
		}
	}
	for _, el := range scored {
		for i := range el.Question.Scores {
			sc := &el.Question.Scores[i]
			if sc.DomainID == 0 || el.ID == 0 {
				continue
			}
			if p, err := s.get(fmt.Sprintf("editScoreAndQuesAssoc&kDomainID=%d&quesKPartID=%d", sc.DomainID, el.ID), mast); err == nil {
				sc.Reverse = parseScoreLink(p)
			} else if e := problem("A question's score", err); e != nil {
				return nil, e
			}
		}
	}
	d.ReadAt = nowISO()
	return d, nil
}

// readTree reads the component tree (and each page's elements), the sub-documents, and every
// element's settings.
func readTree(s *penelopeSession, mast, rev int, d *PenelopeDoc) ([]PenelopeElement, map[string]string, string, error) {
	tree, err := s.get(fmt.Sprintf("tabDocRevComponent&kDocID=%d", rev), mast)
	if err != nil {
		return nil, nil, "", err
	}
	facts, state, body, pages, subs := parseTree(tree)
	if len(pages) > 0 {
		d.UsesPages = true
		body = []PenelopeElement{}
		for _, p := range pages {
			pg, err := s.get(fmt.Sprintf("ajaxPartContents&isForOnePageBody=yes&kPartID=%d", p.ID), mast)
			if err != nil {
				if errors.Is(err, errPenelopeSignedOut) {
					return nil, nil, "", err
				}
				d.Problems = append(d.Problems, "Page "+p.Name+": "+err.Error())
				continue
			}
			_, _, els, _, _ := parseTree(pg)
			body = append(body, PenelopeElement{ID: p.ID, Kind: "page", Name: p.Name, Children: els})
		}
	}
	if err := readSettings(s, mast, rev, body, d); err != nil {
		return nil, nil, "", err
	}
	for _, sub := range subs {
		sd := PenelopeSubDoc{PartID: sub.PartID, RevisionID: sub.RevisionID, Title: sub.Title, Looped: sub.Looped, Required: sub.Required, Body: []PenelopeElement{}}
		if sub.PartID > 0 {
			if p, err := s.get(fmt.Sprintf("editSubDoc&kDocID=%d&kPartID=%d", rev, sub.PartID), mast); err == nil {
				f := readForm(p)
				sd.Looped, sd.Required = f.checked["isLooped"], f.checked["isRequired"]
			} else if errors.Is(err, errPenelopeSignedOut) {
				return nil, nil, "", err
			}
		}
		if t, err := s.get(fmt.Sprintf("tabDocRevComponent&kDocID=%d", sub.RevisionID), mast); err == nil {
			_, _, els, _, _ := parseTree(t)
			if err := readSettings(s, mast, sub.RevisionID, els, d); err != nil {
				return nil, nil, "", err
			}
			sd.Body = els
		} else if errors.Is(err, errPenelopeSignedOut) {
			return nil, nil, "", err
		} else {
			d.Problems = append(d.Problems, "Sub-document "+sub.Title+": "+err.Error())
		}
		d.SubDocs = append(d.SubDocs, sd)
	}
	return body, facts, state, nil
}

// readSettings opens every element's settings screen, a few at a time.
func readSettings(s *penelopeSession, mast, rev int, els []PenelopeElement, d *PenelopeDoc) error {
	var all []*PenelopeElement
	var collect func(list []PenelopeElement)
	collect = func(list []PenelopeElement) {
		for i := range list {
			all = append(all, &list[i])
			collect(list[i].Children)
		}
	}
	collect(els)
	var wg sync.WaitGroup
	var mu sync.Mutex
	var stop error
	failed := 0
	work := make(chan *PenelopeElement)
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for el := range work {
				if el.ID == 0 {
					el.NoSettings = true
					continue
				}
				forQues := -2147483648
				if el.Kind == "question" {
					forQues = rev
				}
				p, err := s.get(fmt.Sprintf("editPart&kPartID=%d&kDocIDForQues=%d", el.ID, forQues), mast)
				if err != nil {
					mu.Lock()
					if errors.Is(err, errPenelopeSignedOut) {
						stop = err
					}
					failed++
					mu.Unlock()
					el.NoSettings = true
					continue
				}
				applyPartSettings(el, p)
			}
		}()
	}
	for _, el := range all {
		mu.Lock()
		halted := stop != nil
		mu.Unlock()
		if halted {
			break
		}
		work <- el
	}
	close(work)
	wg.Wait()
	if stop != nil {
		return stop
	}
	if failed > 0 {
		d.Problems = append(d.Problems, fmt.Sprintf("The settings of %d element%s couldn't be read", failed, plural(failed)))
	}
	return nil
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

func visitElements(d *PenelopeDoc, visit func(*PenelopeElement)) {
	var rec func(list []PenelopeElement)
	rec = func(list []PenelopeElement) {
		for i := range list {
			visit(&list[i])
			rec(list[i].Children)
		}
	}
	rec(d.Body)
	for i := range d.SubDocs {
		rec(d.SubDocs[i].Body)
	}
}

func sortedKeys(m map[int]bool) []int {
	out := make([]int, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Ints(out)
	return out
}

// ── What the toolkit keeps ──────────────────────────────────────────────────

// PenelopeDesign is a form design made from a Penelope document: the document's form, or a linked form
// for one of its composite questions or repeated sub-documents.
type PenelopeDesign struct {
	DesignID string `json:"designId"`
	// main, composite, subdoc
	Role string `json:"role"`
	Name string `json:"name"`
	// The composite's or sub-document's Penelope ID.
	PartID int `json:"partId,omitempty"`
}

// PenelopeTranslation is what the page made of a read document.
type PenelopeTranslation struct {
	TranslatedAt string           `json:"translatedAt"`
	Designs      []PenelopeDesign `json:"designs"`
	// ready, check, work
	Readiness string   `json:"readiness"`
	Notes     []string `json:"notes"`
	// Penelope element ID → the field's GUID in the design, for moving answers later.
	FieldMap map[string]string `json:"fieldMap"`
	// Who the document is completed for (Individual, Case, …): its record type, and so its parent form.
	CompletedFor string `json:"completedFor"`
}

// PenelopeDocStatus is one document in the module's list: Penelope's row, and what the toolkit has of it.
type PenelopeDocStatus struct {
	PenelopeDocInfo
	ReadAt      string               `json:"readAt,omitempty"`
	RevisionID  int                  `json:"revisionId,omitempty"`
	Translation *PenelopeTranslation `json:"translation,omitempty"`
	// Forms created in Apricot from its main design.
	Made []FormDesignMade `json:"made"`
}

type PenelopeStored struct {
	PenelopeDocStatus
	Doc *PenelopeDoc `json:"doc"`
}

func saveRead(site string, d *PenelopeDoc) error {
	b, err := json.Marshal(d)
	if err != nil {
		return err
	}
	_, err = database().Exec(`INSERT INTO penelope_documents (site, doc_id, title, class, revision_id, read_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (site, doc_id) DO UPDATE SET title = excluded.title, class = excluded.class, revision_id = excluded.revision_id, read_at = excluded.read_at, data = excluded.data`,
		site, d.ID, d.Title, d.Class, d.RevisionID, d.ReadAt, string(b))
	return err
}

func saveTranslation(site string, docID int, t PenelopeTranslation) error {
	t.TranslatedAt = nowISO()
	if t.Designs == nil {
		t.Designs = []PenelopeDesign{}
	}
	if t.Notes == nil {
		t.Notes = []string{}
	}
	b, err := json.Marshal(t)
	if err != nil {
		return err
	}
	tx, err := database().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`UPDATE penelope_documents SET translation = ? WHERE site = ? AND doc_id = ?`, string(b), site, docID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return httpErr(404, "Read the document from Penelope first.")
	}
	if _, err := tx.Exec(`DELETE FROM penelope_designs WHERE site = ? AND doc_id = ?`, site, docID); err != nil {
		return err
	}
	for _, d := range t.Designs {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO penelope_designs (design_id, site, doc_id, role) VALUES (?, ?, ?, ?)`, d.DesignID, site, docID, d.Role); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// storedPenelope lists what the toolkit has of a site's documents: by document ID.
func storedPenelope(site string, docID int) (map[int]*PenelopeStored, error) {
	q := `SELECT doc_id, title, class, revision_id, read_at, translation, data FROM penelope_documents WHERE site = ?`
	args := []any{site}
	if docID > 0 {
		q += " AND doc_id = ?"
		args = append(args, docID)
	}
	rows, err := database().Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int]*PenelopeStored{}
	for rows.Next() {
		var s PenelopeStored
		var translation, data string
		if err := rows.Scan(&s.ID, &s.Title, &s.Class, &s.RevisionID, &s.ReadAt, &translation, &data); err != nil {
			return nil, err
		}
		s.Made = []FormDesignMade{}
		if translation != "" {
			var t PenelopeTranslation
			if json.Unmarshal([]byte(translation), &t) == nil {
				s.Translation = &t
				// Translations made before the record type was kept: it's in the read.
				if t.CompletedFor == "" {
					var d struct {
						CompletedFor string `json:"completedFor"`
					}
					if json.Unmarshal([]byte(data), &d) == nil {
						t.CompletedFor = d.CompletedFor
					}
				}
			}
		}
		if docID > 0 {
			var d PenelopeDoc
			if json.Unmarshal([]byte(data), &d) == nil {
				s.Doc = &d
			}
		}
		out[s.ID] = &s
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	made, err := madeFrom()
	if err != nil {
		return nil, err
	}
	for _, s := range out {
		if s.Translation == nil {
			continue
		}
		for _, d := range s.Translation.Designs {
			if d.Role == "main" && made[d.DesignID] != nil {
				s.Made = made[d.DesignID]
			}
		}
	}
	return out, nil
}

func penelopeDocList(s *penelopeSession) ([]PenelopeDocStatus, error) {
	page, err := s.get("ajaxSearchDocList", 0)
	if err != nil {
		return nil, err
	}
	docs := parseDocList(page)
	penelopeMu.Lock()
	s.docs = map[int]PenelopeDocInfo{}
	for _, d := range docs {
		s.docs[d.ID] = d
	}
	penelopeMu.Unlock()
	stored, err := storedPenelope(s.Site, 0)
	if err != nil {
		return nil, err
	}
	out := make([]PenelopeDocStatus, 0, len(docs))
	for _, d := range docs {
		st := PenelopeDocStatus{PenelopeDocInfo: d, Made: []FormDesignMade{}}
		if k := stored[d.ID]; k != nil {
			st.ReadAt, st.RevisionID, st.Translation, st.Made = k.ReadAt, k.RevisionID, k.Translation, k.Made
		}
		out = append(out, st)
	}
	return out, nil
}

func penelopeRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/penelope/session", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		penelopeMu.Lock()
		defer penelopeMu.Unlock()
		if penelopeNow == nil {
			return map[string]any{"site": "", "signedIn": false}, nil
		}
		return map[string]any{"site": penelopeNow.Site, "signedIn": true}, nil
	}))
	mux.HandleFunc("PUT /api/penelope/session", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			Site   string `json:"site"`
			Cookie string `json:"cookie"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		s, n, err := signInPenelope(body.Site, body.Cookie)
		if err != nil {
			return nil, err
		}
		return map[string]any{"site": s.Site, "signedIn": true, "documents": n}, nil
	}))
	mux.HandleFunc("DELETE /api/penelope/session", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		penelopeMu.Lock()
		penelopeNow = nil
		penelopeMu.Unlock()
		return map[string]bool{"ok": true}, nil
	}))
	mux.HandleFunc("GET /api/penelope/documents", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		s, err := currentPenelope()
		if err != nil {
			return nil, err
		}
		return penelopeDocList(s)
	}))
	mux.HandleFunc("POST /api/penelope/documents/{id}/read", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		s, err := currentPenelope()
		if err != nil {
			return nil, err
		}
		id, _ := strconv.Atoi(r.PathValue("id"))
		if id <= 0 {
			return nil, httpErr(400, "That isn't a Penelope document ID.")
		}
		d, err := readPenelopeDoc(s, id)
		if err != nil {
			return nil, err
		}
		if err := saveRead(s.Site, d); err != nil {
			return nil, err
		}
		return storedOne(s.Site, id)
	}))
	// What the toolkit kept of a document. Works without a session.
	mux.HandleFunc("GET /api/penelope/documents/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		id, _ := strconv.Atoi(r.PathValue("id"))
		return storedOne(r.URL.Query().Get("site"), id)
	}))
	mux.HandleFunc("PUT /api/penelope/documents/{id}/translation", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		id, _ := strconv.Atoi(r.PathValue("id"))
		var body struct {
			Site        string              `json:"site"`
			Translation PenelopeTranslation `json:"translation"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		if err := saveTranslation(body.Site, id, body.Translation); err != nil {
			return nil, err
		}
		return storedOne(body.Site, id)
	}))
	// Which design came from which document, for the canvas's notes and its way back.
	mux.HandleFunc("GET /api/penelope/designs/{designId}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var site string
		var docID int
		err := database().QueryRow(`SELECT site, doc_id FROM penelope_designs WHERE design_id = ?`, r.PathValue("designId")).Scan(&site, &docID)
		if errors.Is(err, sql.ErrNoRows) {
			return map[string]any{"site": "", "docId": 0}, nil
		}
		if err != nil {
			return nil, err
		}
		return map[string]any{"site": site, "docId": docID}, nil
	}))
}

func storedOne(site string, id int) (*PenelopeStored, error) {
	all, err := storedPenelope(site, id)
	if err != nil {
		return nil, err
	}
	s := all[id]
	if s == nil {
		return nil, httpErr(404, "The toolkit hasn't read this document from Penelope.")
	}
	return s, nil
}
