package main

// Penelope's document builder pages, read into a plain model of the document (PenelopeDoc). The model
// mirrors Penelope, not Apricot: the page (src/web/pages/penelope/translate.ts) turns it into a form
// design. Keeping the two apart means a better translation never needs Penelope to be read again.
//
// The tests in penelope_test.go show the pages' shape and what each field means.

import (
	"regexp"
	"strconv"
	"strings"

	"golang.org/x/net/html"
)

// PenelopeDocInfo is one row of Penelope's document list.
type PenelopeDocInfo struct {
	ID       int    `json:"id"`
	Title    string `json:"title"`
	Class    string `json:"class"`
	Category string `json:"category"`
}

// PenelopeDoc is one document template's revision, as the builder shows it.
type PenelopeDoc struct {
	ID          int    `json:"id"`
	RevisionID  int    `json:"revisionId"`
	Title       string `json:"title"`
	ShortTitle  string `json:"shortTitle"`
	Description string `json:"description"`
	Class       string `json:"class"`
	// "Currently in use; has been finalized", "In progress; has not been finalized", …
	RevisionState string `json:"revisionState"`
	CompletedFor  string `json:"completedFor"`
	ClientFacing  bool   `json:"clientFacing"`
	UsesPages     bool   `json:"usesPages"`
	// The main body's elements. With pages on, the pages, each holding its elements.
	Body            []PenelopeElement     `json:"body"`
	SubDocs         []PenelopeSubDoc      `json:"subDocs"`
	Signatures      []PenelopeSignature   `json:"signatures"`
	SignatureHeader string                `json:"signatureHeader"`
	SignatureFooter string                `json:"signatureFooter"`
	Conditions      []PenelopeCondition   `json:"conditions"`
	Stages          []PenelopeStage       `json:"stages"`
	Scores          []PenelopeScore       `json:"scores"`
	Lists           map[int]*PenelopeList `json:"lists"`
	// Screens that couldn't be read. The translation says what may be missing because of them.
	Problems []string `json:"problems"`
	ReadAt   string   `json:"readAt"`
}

// PenelopeElement is a page, section, group, composite question or question.
type PenelopeElement struct {
	ID int `json:"id"`
	// page, section, group, composite, question
	Kind string `json:"kind"`
	// The internal name ("1", "Header"), or the question's text.
	Name string `json:"name"`
	// The title people see ("Contact Information:"). Sections, groups, composites and pages.
	Title     string `json:"title,omitempty"`
	Header    string `json:"header,omitempty"`
	Footer    string `json:"footer,omitempty"`
	Float     bool   `json:"float,omitempty"`
	Width     int    `json:"width,omitempty"`
	PageBreak bool   `json:"pageBreak,omitempty"`
	Numbered  bool   `json:"numbered,omitempty"`
	// "1. 2. 3.", "(a) (b) (c)", …
	NumberFormat  string `json:"numberFormat,omitempty"`
	DisplayRadio  bool   `json:"displayRadio,omitempty"`
	ShowAllLabels bool   `json:"showAllLabels,omitempty"`
	ShowTotals    bool   `json:"showTotals,omitempty"`
	UseAbbrev     bool   `json:"useAbbrev,omitempty"`
	SubLabel      string `json:"subLabel,omitempty"`
	// Settings couldn't be read (a licensed template hides the element's ID, or the screen failed).
	NoSettings bool              `json:"noSettings,omitempty"`
	Question   *PenelopeQuestion `json:"question,omitempty"`
	Children   []PenelopeElement `json:"children,omitempty"`
}

type PenelopeQuestion struct {
	// Number, Text, Yes/No, Date, List, User, Service, Case Service, Comment, Data Field, Data List, Site
	Type string `json:"type"`
	// "Radio List (single)", "Short Text", "##0", "Currency ($#,###)", …
	Format string `json:"format"`
	// Optional, Required, Required with N/A
	Answer   string `json:"answer"`
	HideNA   bool   `json:"hideNA,omitempty"`
	Default  string `json:"default,omitempty"`
	Decimals string `json:"decimals,omitempty"`
	Lower    string `json:"lower,omitempty"`
	Upper    string `json:"upper,omitempty"`
	// Point Scale's end texts.
	LowerText string `json:"lowerText,omitempty"`
	UpperText string `json:"upperText,omitempty"`
	// Date: future dates not allowed.
	NoFutureDates bool   `json:"noFutureDates,omitempty"`
	ListID        int    `json:"listId,omitempty"`
	ListName      string `json:"listName,omitempty"`
	UseOther      bool   `json:"useOther,omitempty"`
	// Follow-up comment box: "Rich Text" or "Short Text".
	CommentType  string `json:"commentType,omitempty"`
	CommentLabel string `json:"commentLabel,omitempty"`
	Help         string `json:"help,omitempty"`
	Inline       bool   `json:"inline,omitempty"`
	Abbrev       string `json:"abbrev,omitempty"`
	Shared       bool   `json:"shared,omitempty"`
	// A composite's key question.
	Key bool `json:"key,omitempty"`
	// Data Field and Data List: where the value comes from.
	DataSource string `json:"dataSource,omitempty"`
	DataField  string `json:"dataField,omitempty"`
	// Conditions set on this question (their IDs; Conditions has them).
	Conditions []int               `json:"conditions,omitempty"`
	Scores     []PenelopeQuesScore `json:"scores,omitempty"`
}

// PenelopeQuesScore is a question's part in a score: "ACE Score; Multiply 1.000000".
type PenelopeQuesScore struct {
	DomainID int    `json:"domainId"`
	Score    string `json:"score"`
	Operator string `json:"operator"`
	Weight   string `json:"weight"`
	Reverse  bool   `json:"reverse,omitempty"`
}

type PenelopeSubDoc struct {
	PartID     int    `json:"partId"`
	RevisionID int    `json:"revisionId"`
	Title      string `json:"title"`
	Looped     bool   `json:"looped"`
	Required   bool   `json:"required"`
	// The sub-document's own elements.
	Body []PenelopeElement `json:"body"`
}

type PenelopeSignature struct {
	Type       string `json:"type"`
	Text       string `json:"text"`
	NameFormat string `json:"nameFormat"`
	// "Row 1 on the left side"
	Location string `json:"location"`
	Row      int    `json:"row"`
	Right    bool   `json:"right"`
}

type PenelopeCondition struct {
	ID       int      `json:"id"`
	Name     string   `json:"name"`
	Question string   `json:"question"`
	Rule     string   `json:"rule"`
	Criteria []string `json:"criteria"`
	// "Hide Composite Question Test [Composite Question]"
	Actions []string `json:"actions"`
}

type PenelopeStage struct {
	Name  string   `json:"name"`
	Rules []string `json:"rules"`
}

type PenelopeScore struct {
	DomainID int    `json:"domainId"`
	Name     string `json:"name"`
	// Class, Calculation (Sum, Average…), No Response Limit, Threshold, Mean, …
	Facts map[string]string `json:"facts"`
}

type PenelopeList struct {
	ID      int                 `json:"id"`
	Name    string              `json:"name"`
	Shared  bool                `json:"shared"`
	Scored  bool                `json:"scored"`
	Columns int                 `json:"columns"`
	Values  []PenelopeListValue `json:"values"`
}

type PenelopeListValue struct {
	Name    string `json:"name"`
	Default bool   `json:"default,omitempty"`
	Score   string `json:"score,omitempty"`
}

// ── The document list ───────────────────────────────────────────────────────

// parseDocList reads ajaxSearchDocList: one row per document, its title linking to viewDoc.
func parseDocList(page string) []PenelopeDocInfo {
	root := parseHTML(scriptless(page))
	out := []PenelopeDocInfo{}
	seen := map[int]bool{}
	for _, tr := range findAll(root, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "tr" }) {
		link := findFirst(tr, func(n *html.Node) bool {
			return n.Type == html.ElementNode && n.Data == "a" && queryInt(attr(n, "href"), "kDocMastID") > 0
		})
		if link == nil {
			continue
		}
		id := queryInt(attr(link, "href"), "kDocMastID")
		if seen[id] {
			continue
		}
		seen[id] = true
		var cells []string
		for td := tr.FirstChild; td != nil; td = td.NextSibling {
			if td.Type == html.ElementNode && td.Data == "td" {
				cells = append(cells, textOf(td))
			}
		}
		d := PenelopeDocInfo{ID: id, Title: textOf(link)}
		// Title, class, category (the category may be missing).
		rest := []string{}
		for _, c := range cells {
			if c != "" && c != d.Title {
				rest = append(rest, c)
			}
		}
		if len(rest) > 0 {
			d.Class = rest[0]
		}
		if len(rest) > 1 {
			d.Category = rest[1]
		}
		out = append(out, d)
	}
	return out
}

// ── The document and its revisions ──────────────────────────────────────────

var revInRibbon = regexp.MustCompile(`setAndLoadDocRev\((\d+)`)

// pickRevision reads ajaxDocRevTimeList: the revision in use ("Current"), else the first one listed.
func pickRevision(page string) int {
	root := parseHTML(page)
	first := 0
	for _, n := range findAll(root, func(n *html.Node) bool { return hasClass(n, "ribbonElemDiv") }) {
		m := revInRibbon.FindStringSubmatch(attr(n, "onclick"))
		if m == nil {
			continue
		}
		id, _ := strconv.Atoi(m[1])
		if first == 0 {
			first = id
		}
		if strings.Contains(textOf(n), "Current") {
			return id
		}
	}
	return first
}

// draftRevision is the revision the document page opens with (an in-progress one), if any.
func draftRevision(page string) int {
	if m := regexp.MustCompile(`var curKDocID = (\d+)`).FindStringSubmatch(page); m != nil {
		if id, _ := strconv.Atoi(m[1]); id > 0 {
			return id
		}
	}
	return 0
}

// ── The component tree ──────────────────────────────────────────────────────

type treePage struct {
	ID   int
	Name string
}

type treeSubDoc struct {
	PartID, RevisionID int
	Title              string
	Looped, Required   bool
}

var subDocLine = regexp.MustCompile(`This sub document, (.+), is (not )?required and will (not )?be looped`)

// parseTree reads tabDocRevComponent (or one page's ajaxPartContents): the revision's facts, its
// elements in order and nested as shown, its pages and its sub-documents.
func parseTree(page string) (facts map[string]string, state string, body []PenelopeElement, pages []treePage, subs []treeSubDoc) {
	root := parseHTML(scriptless(page))
	facts = map[string]string{}
	if box := findFirst(root, func(n *html.Node) bool { return attr(n, "id") == "divDocRevInfoBoxID" }); box != nil {
		facts = labeledValues(box)
		t := textOf(box)
		if i := strings.Index(t, "finalized"); i >= 0 {
			state = t[:i+len("finalized")]
		}
	}
	for _, a := range findAll(root, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "a" }) {
		if href := attr(a, "href"); actionOf(href) == "viewPageElement" {
			pages = append(pages, treePage{ID: queryInt(href, "kPartID"), Name: textOf(a)})
		}
	}
	if list := findFirst(root, func(n *html.Node) bool { return attr(n, "id") == "divAppendedDocListID" }); list != nil {
		for _, box := range findAll(list, func(n *html.Node) bool { return hasClass(n, "cbb") }) {
			var s treeSubDoc
			for _, a := range findAll(box, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "a" }) {
				href := attr(a, "href")
				switch actionOf(href) {
				case "viewDoc":
					s.RevisionID = queryInt(href, "kDocID")
				case "editSubDoc":
					s.PartID = queryInt(href, "kPartID")
				}
			}
			if m := subDocLine.FindStringSubmatch(textOf(box)); m != nil {
				s.Title, s.Required, s.Looped = m[1], m[2] == "", m[3] == ""
			}
			if s.RevisionID > 0 {
				subs = append(subs, s)
			}
		}
		list.Parent.RemoveChild(list)
	}
	content := findFirst(root, func(n *html.Node) bool { return attr(n, "id") == "divPageContentID" })
	if content == nil {
		content = root
	}
	body = parseElements(content)
	return
}

var aMoreLess = regexp.MustCompile(`^(?:aMoreLessID|trQuesInfoID)(\d+)`)

// parseElements reads the elements directly under n: a container is a partBlockDiv followed by its
// partBlockContentTable (its children); a question is a partQuesTable followed by its partQuesContentTable.
func parseElements(n *html.Node) []PenelopeElement {
	out := []PenelopeElement{}
	consumed := map[*html.Node]bool{}
	var visit func(x *html.Node)
	visit = func(x *html.Node) {
		for c := x.FirstChild; c != nil; c = c.NextSibling {
			if consumed[c] || c.Type != html.ElementNode {
				continue
			}
			switch {
			case hasClass(c, "partBlockDiv"):
				el, ok := containerHeader(c)
				if next := nextElement(c); next != nil && hasClass(next, "partBlockContentTable") {
					consumed[next] = true
					el.Children = parseElements(next)
				}
				if ok {
					out = append(out, el)
				} else {
					out = append(out, el.Children...)
				}
			case hasClass(c, "partQuesTable"):
				el := questionHeader(c)
				if next := nextElement(c); next != nil && hasClass(next, "partQuesContentTable") {
					consumed[next] = true
					questionDetail(&el, next)
				}
				out = append(out, el)
			default:
				visit(c)
			}
		}
	}
	visit(n)
	return out
}

func nextElement(n *html.Node) *html.Node {
	for s := n.NextSibling; s != nil; s = s.NextSibling {
		if s.Type == html.ElementNode {
			return s
		}
	}
	return nil
}

var containerKinds = map[string]string{"Section": "section", "Group": "group", "Composite Question": "composite", "Page": "page"}

func containerHeader(n *html.Node) (PenelopeElement, bool) {
	var el PenelopeElement
	link := findFirst(n, func(x *html.Node) bool { return x.Type == html.ElementNode && x.Data == "a" && attr(x, "title") != "" })
	if link == nil {
		return el, false
	}
	title := attr(link, "title")
	for prefix, kind := range containerKinds {
		if strings.HasPrefix(title, prefix+": ") {
			el.Kind, el.Name = kind, strings.TrimSpace(strings.TrimPrefix(title, prefix+": "))
		}
	}
	if el.Kind == "" {
		return el, false
	}
	el.ID = queryInt(attr(link, "href"), "kPartID")
	return el, true
}

var bracketed = regexp.MustCompile(`\[\s*([^\]]+?)\s*\]`)

func questionHeader(n *html.Node) PenelopeElement {
	el := PenelopeElement{Kind: "question", Question: &PenelopeQuestion{}}
	q := el.Question
	for _, a := range findAll(n, func(x *html.Node) bool { return x.Type == html.ElementNode && x.Data == "a" }) {
		href, title := attr(a, "href"), attr(a, "title")
		if strings.HasPrefix(title, "Question: ") {
			el.Name = strings.TrimSpace(strings.TrimPrefix(title, "Question: "))
			if id := queryInt(href, "kPartID"); id > 0 {
				el.ID = id
			}
		}
		if actionOf(href) == "viewQuesListGroup" {
			q.ListID, q.ListName = queryInt(href, "kQuesListGroupID"), textOf(a)
		}
		if m := aMoreLess.FindStringSubmatch(attr(a, "id")); m != nil && el.ID == 0 {
			el.ID, _ = strconv.Atoi(m[1])
		}
	}
	text := textOf(n)
	for _, m := range bracketed.FindAllStringSubmatch(text, -1) {
		if m[1] == "key" {
			q.Key = true
		} else if q.ListName == "" && !strings.Contains(el.Name, m[0]) {
			q.ListName = m[1]
		}
	}
	return el
}

var scoreLine = regexp.MustCompile(`^(.+?); (Add|Subtract|Multiply|Divide|Exponent) (-?[\d.]+)$`)

func questionDetail(el *PenelopeElement, n *html.Node) {
	q := el.Question
	if el.ID == 0 {
		if tr := findFirst(n, func(x *html.Node) bool { return aMoreLess.MatchString(attr(x, "id")) }); tr != nil {
			el.ID, _ = strconv.Atoi(aMoreLess.FindStringSubmatch(attr(tr, "id"))[1])
		}
	}
	f := labeledValues(n)
	q.Type, q.Format, q.Answer = f["Question Type"], f["Question Format"], f["Question Answer"]
	q.DataSource = f["Data"]
	if v := f["Data Field"]; v != "" {
		q.DataField = v
	}
	if v := f["Data List"]; v != "" {
		q.DataField = v
	}
	var domains []int
	for _, a := range findAll(n, func(x *html.Node) bool { return x.Type == html.ElementNode && x.Data == "a" }) {
		href := attr(a, "href")
		switch actionOf(href) {
		case "viewCondition":
			q.Conditions = append(q.Conditions, queryInt(href, "kDocConditionID"))
		case "editScoreAndQuesAssoc":
			domains = append(domains, queryInt(href, "kDomainID"))
		}
	}
	walk(n, func(x *html.Node) bool {
		if x.Type == html.TextNode {
			if m := scoreLine.FindStringSubmatch(strings.TrimSpace(x.Data)); m != nil {
				s := PenelopeQuesScore{Score: m[1], Operator: m[2], Weight: m[3]}
				if i := len(q.Scores); i < len(domains) {
					s.DomainID = domains[i]
				}
				q.Scores = append(q.Scores, s)
			}
		}
		return true
	})
}

// ── Element settings (editPart) ─────────────────────────────────────────────

func applyPartSettings(el *PenelopeElement, page string) {
	f := readForm(page)
	if el.Kind != "question" {
		if t := strings.TrimSpace(f.values["blocktitle"]); t != "" {
			el.Title = t
		}
		if n := strings.TrimSpace(f.values["partname"]); n != "" {
			el.Name = n
		}
		el.Header = strings.TrimSpace(f.values["blockheadertext"])
		el.Footer = strings.TrimSpace(f.values["blockfootertext"])
		switch f.values["radioElementSection"] {
		case "floatSection":
			el.Float = true
		case "pageBreakBeforeSection":
			el.PageBreak = true
		}
		if w, _ := strconv.Atoi(strings.TrimSpace(f.values["sectionwidth"])); w > 0 && w <= 100 {
			el.Width = w
		}
		el.Numbered = f.checked["numberpart"]
		if el.Numbered {
			el.NumberFormat = f.choice("kpartnumberingid")
		}
		el.DisplayRadio = f.checked["displayradio"]
		el.ShowAllLabels = f.checked["showalllabels"]
		el.ShowTotals = f.checked["showtotals"]
		el.UseAbbrev = f.checked["useabbrev"]
		el.SubLabel = strings.TrimSpace(f.values["sublabel"])
		return
	}
	q := el.Question
	if n := strings.TrimSpace(f.values["partname"]); n != "" {
		el.Name = n
	}
	if c := f.choice("kPartQuesFormatID"); c != "" {
		q.Format = c
	}
	if c := f.choice("kPartQuesAnsID"); c != "" {
		q.Answer = c
	}
	q.HideNA = f.checked["hideNA"]
	q.Default = strings.TrimSpace(f.values["quesDefault"])
	q.Decimals = firstNonEmpty(f.values["decPlaces_oth"], f.values["decPlaces_pts"])
	q.Lower = firstNonEmpty(f.values["limitLower_oth"], f.values["limitLower_pts"])
	q.Upper = firstNonEmpty(f.values["limitUpper_oth"], f.values["limitUpper_pts"])
	q.LowerText = strings.TrimSpace(f.values["lowerEndPointText"])
	q.UpperText = strings.TrimSpace(f.values["upperEndPointText"])
	if _, has := f.values["allowFutureDate"]; !has && strings.HasPrefix(q.Type, "Date") && strings.Contains(page, `name="allowFutureDate"`) {
		q.NoFutureDates = true
	}
	q.UseOther = f.checked["quesUseOther"]
	if f.values["quesListGroupOption"] == "2" {
		if id, _ := strconv.Atoi(f.values["listGrpOpt2"]); id > 0 {
			q.ListID, q.ListName = id, f.choice("listGrpOpt2")
		}
	} else if id, _ := strconv.Atoi(f.values["listGrpOpt1"]); id > 0 && q.ListID == 0 {
		q.ListID = id
	}
	if c := f.choice("kPartQuesCommTypeID"); c != "" && c != "None" {
		q.CommentType, q.CommentLabel = c, strings.TrimSpace(f.values["quesCommText"])
	}
	q.Help = strings.TrimSpace(f.values["quesHelpText"])
	q.Inline = f.checked["quesInline"]
	q.Abbrev = strings.TrimSpace(f.values["abbrev"])
	q.Shared = f.checked["shareques"]
	if q.DataSource == "" {
		q.DataSource = f.choice("dummyQuerySpecID")
	}
	if q.DataField == "" {
		q.DataField = f.choice("comboDataQueryKey")
	}
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if s = strings.TrimSpace(s); s != "" {
			return s
		}
	}
	return ""
}

// ── Other screens ───────────────────────────────────────────────────────────

// tableRows is each row's cell texts, the heading row included.
func tableRows(t *html.Node) [][]string {
	var rows [][]string
	for _, tr := range findAll(t, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "tr" }) {
		var cells []string
		for td := tr.FirstChild; td != nil; td = td.NextSibling {
			if td.Type == html.ElementNode && (td.Data == "td" || td.Data == "th") {
				cells = append(cells, textOf(td))
			}
		}
		if len(cells) > 0 {
			rows = append(rows, cells)
		}
	}
	return rows
}

// box is the content box headed by an h2 with this text.
func box(root *html.Node, heading string) *html.Node {
	h := findFirst(root, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "h2" && textOf(n) == heading })
	if h == nil {
		return nil
	}
	return h.Parent
}

// boxText is the free text of a box (a header or footer), "" when it says none is defined.
func boxText(root *html.Node, heading string) string {
	b := box(root, heading)
	if b == nil {
		return ""
	}
	var parts []string
	for c := b.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.ElementNode && c.Data == "div" {
			parts = append(parts, textOf(c))
		}
	}
	t := strings.TrimSpace(strings.Join(parts, " "))
	if strings.HasPrefix(t, "No ") && strings.HasSuffix(t, " defined") {
		return ""
	}
	return t
}

var sigLocation = regexp.MustCompile(`Row (\d+) on the (left|right) side`)

func parseSignatures(page string) (sigs []PenelopeSignature, header, footer string) {
	root := parseHTML(scriptless(page))
	header, footer = boxText(root, "Header"), boxText(root, "Footer")
	t := findFirst(root, func(n *html.Node) bool { return attr(n, "id") == "tableSigListID" })
	if t == nil {
		return nil, header, footer
	}
	rows := tableRows(t)
	for _, r := range rows[min(1, len(rows)):] {
		if len(r) < 4 {
			continue
		}
		s := PenelopeSignature{Type: r[0], Text: r[1], NameFormat: r[2], Location: r[3]}
		if m := sigLocation.FindStringSubmatch(r[3]); m != nil {
			s.Row, _ = strconv.Atoi(m[1])
			s.Right = m[2] == "right"
		}
		sigs = append(sigs, s)
	}
	return sigs, header, footer
}

func parseCondition(id int, page string) PenelopeCondition {
	root := parseHTML(scriptless(page))
	c := PenelopeCondition{ID: id, Criteria: []string{}, Actions: []string{}}
	// The name is the screen's heading (h3 in the top options).
	if top := findFirst(root, func(n *html.Node) bool { return hasClass(n, "topTabOptions") }); top != nil {
		if h := findFirst(top, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "h3" }); h != nil {
			c.Name = textOf(h)
		}
	}
	f := labeledValues(root)
	c.Question, c.Rule = f["Question"], f["Rule"]
	for key, into := range map[string]*[]string{"criteriaTableID": &c.Criteria, "appliedTableID": &c.Actions} {
		if t := findFirst(root, func(n *html.Node) bool { return attr(n, "id") == key }); t != nil {
			rows := tableRows(t)
			for _, r := range rows[min(1, len(rows)):] {
				if len(r) > 0 && r[0] != "" {
					*into = append(*into, r[0])
				}
			}
		}
	}
	return c
}

var stageHeading = regexp.MustCompile(` of ".*"$`)

// parseStages reads tabDocRevStageRules: each stage's name, then the rules under it.
func parseStages(page string) []PenelopeStage {
	out := []PenelopeStage{}
	for _, line := range pageLines(page) {
		if stageHeading.MatchString(line) {
			out = append(out, PenelopeStage{Name: line, Rules: []string{}})
		} else if n := len(out); n > 0 {
			out[n-1].Rules = append(out[n-1].Rules, line)
		}
	}
	return out
}

var blockEnd = regexp.MustCompile(`(?i)<br\s*/?>|</(tr|p|div|h\d|li|table)>`)

// pageLines is the page's visible text, one line per block.
func pageLines(page string) []string {
	s := blockEnd.ReplaceAllString(scriptless(page), "\n")
	var out []string
	for _, l := range strings.Split(textWithBreaks(s), "\n") {
		if l = strings.TrimSpace(spaces.ReplaceAllString(l, " ")); l != "" {
			out = append(out, l)
		}
	}
	return out
}

func textWithBreaks(s string) string {
	root := parseHTML(s)
	var b strings.Builder
	walk(root, func(x *html.Node) bool {
		if x.Type == html.ElementNode && (x.Data == "script" || x.Data == "style") {
			return false
		}
		if x.Type == html.TextNode {
			b.WriteString(strings.ReplaceAll(x.Data, " ", " "))
		}
		return true
	})
	return b.String()
}

func parseScore(domainID int, page string) PenelopeScore {
	root := parseHTML(scriptless(page))
	f := labeledValues(root)
	s := PenelopeScore{DomainID: domainID, Name: f["Score"], Facts: map[string]string{}}
	if s.Name == "" {
		// The score's name is the heading after "Score".
		lines := pageLines(page)
		for i, l := range lines {
			if l == "Score" && i+1 < len(lines) {
				s.Name = lines[i+1]
				break
			}
		}
	}
	for k, v := range f {
		if k != "Score" {
			s.Facts[k] = v
		}
	}
	return s
}

func parseScoreLink(page string) (reverse bool) {
	return readForm(page).checked["reverseScale"]
}

func parseList(id int, page string) *PenelopeList {
	root := parseHTML(scriptless(page))
	l := &PenelopeList{ID: id, Values: []PenelopeListValue{}}
	if h := findFirst(root, func(n *html.Node) bool { return n.Type == html.ElementNode && n.Data == "h3" }); h != nil {
		l.Name = textOf(h)
	}
	f := labeledValues(root)
	l.Shared, l.Scored = f["Share List"] == "Yes", f["Score List"] == "Yes"
	l.Columns, _ = strconv.Atoi(f["Number of Columns"])
	t := findFirst(root, func(n *html.Node) bool { return attr(n, "id") == "tableActiveID" })
	if t == nil {
		return l
	}
	rows := tableRows(t)
	if len(rows) == 0 {
		return l
	}
	col := map[string]int{}
	for i, h := range rows[0] {
		col[h] = i
	}
	get := func(r []string, name string) string {
		if i, ok := col[name]; ok && i < len(r) {
			return r[i]
		}
		return ""
	}
	for _, r := range rows[1:] {
		v := PenelopeListValue{Name: get(r, "Name"), Default: get(r, "Default Answer") == "Yes"}
		v.Score = firstNonEmpty(get(r, "Score"), get(r, "Score Value"), get(r, "Value"))
		if v.Name != "" {
			l.Values = append(l.Values, v)
		}
	}
	return l
}

// docSettings reads editDoc (title, short title, description) and editDocRev (client facing, pages).
func applyDocSettings(d *PenelopeDoc, editDoc, editDocRev string) {
	f := readForm(editDoc)
	if t := strings.TrimSpace(f.values["doctitle"]); t != "" {
		d.Title = t
	}
	d.ShortTitle = strings.TrimSpace(f.values["docshort"])
	if v := strings.TrimSpace(textOf(parseHTML(f.values["docdescription"]))); v != "" {
		d.Description = v
	}
	r := readForm(editDocRev)
	if v, ok := r.values["docisexternal"]; ok {
		d.ClientFacing = v == "yes"
	}
	d.UsesPages = r.checked["docrevusepages"] || r.values["docrevusepages"] == "yes"
}
