package main

// The Penelope reader, on small pages shaped like the document builder's (made up for the tests, no
// customer or Penelope content), and on a fake Penelope server.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

const testTree = `<div id="divDocRevInfoBoxID"><div class="cbb">Currently in use; has been finalized <a href="x">Edit</a>
<table class="tableSingle formatTable"><tr><td class="title">Client Facing</td><td>Yes</td></tr><tr><td class="title">Completed for</td><td>Individual</td></tr></table></div></div>
<div id="divPageContentID"><div id="cbbPart_100">
 <table class="verticalAlignTable partQuesTable"><tr><td>
   <a href="javascript:iframeLoadPage('/documentControl?actionType=editPart&kPartID=201&kDocIDForQues=900&componentSecurity=', 'medium');" title="Question: Program">Program</a>
   [<span><a href="javascript:x('/documentControl?actionType=viewQuesListGroup&kQuesListGroupID=301')">Programs</a></span>]
 </td><td class="hAlignRight"><a id="aMoreLessID201">Show Detail</a></td></tr></table>
 <table class="verticalAlignTable partQuesContentTable"><tr id="trQuesInfoID201"><td>
   <table class="tableSingle formatTable"><tr><td class="title">Question Type</td><td>List</td></tr><tr><td class="title">Question Format</td><td>Radio List (single)</td></tr><tr><td class="title">Question Answer</td><td>Required</td></tr></table>
   <table class="formatTable"><tr><td>Condition <a href="javascript:x('/documentControl?actionType=viewCondition&kDocConditionID=401')">When other</a></td></tr></table>
 </td></tr></table>
 <div class="partBlockDiv"><table class="partBlockTable"><tr><td><a href="javascript:iframeLoadPage('/documentControl?actionType=editPart&kPartID=110&kDocIDForQues=-2147483648')" title="Section: A">Section: A</a></td></tr></table></div>
 <table class="partBlockContentTable"><tr><td></td><td><div>
   <div class="partBlockDiv"><table class="partBlockTable"><tr><td><a href="javascript:x('/documentControl?actionType=editPart&kPartID=120')" title="Composite Question: Visits">Composite Question: Visits</a></td></tr></table></div>
   <table class="partBlockContentTable"><tr><td></td><td>
     <table class="verticalAlignTable partQuesTable"><tr><td>[key] <a href="javascript:top.frm_content.doAlert('A licensed template may not be edited.');" title="Question: Where?">Where?</a></td><td><a id="aMoreLessID202ck">Show Detail</a></td></tr></table>
     <table class="verticalAlignTable partQuesContentTable"><tr id="trQuesInfoID202ck"><td><table class="tableSingle formatTable"><tr><td class="title">Question Type</td><td>Text</td></tr></table></td></tr></table>
   </td></tr></table>
   <table class="verticalAlignTable partQuesTable"><tr><td><a title="Question: Score me">Score me</a></td><td><a id="aMoreLessID203">Show Detail</a></td></tr></table>
   <table class="verticalAlignTable partQuesContentTable"><tr id="trQuesInfoID203"><td><table class="tableSingle formatTable"><tr><td class="title">Question Type</td><td>List</td></tr></table>
     <table class="formatTable"><tr><td>Score</td><td>Total; Multiply 2.000000 <a href="javascript:x('/documentControl?actionType=editScoreAndQuesAssoc&kDomainID=501&quesKPartID=203')">Edit</a></td></tr></table></td></tr></table>
 </div></td></tr></table>
</div></div>
<div id="divAppendedDocListID"><div class="cbWrapper"><div class="cbb box_t4"><h2><a href="/documentControl?actionType=viewDoc&kDocID=950">Main Body</a></h2>
 <h6><a href="javascript:iframeLoadPage('/documentControl?actionType=editSubDoc&kDocID=900&kPartID=601&componentSecurity=', 'tiny');">Edit</a></h6>
 <div>This sub document, Follow Up, is not required and will be looped for Individual</div></div></div></div>`

func TestPenelopeTree(t *testing.T) {
	facts, state, body, pages, subs := parseTree(testTree)
	if facts["Completed for"] != "Individual" || facts["Client Facing"] != "Yes" || state != "Currently in use; has been finalized" {
		t.Fatalf("facts %v, state %q", facts, state)
	}
	if len(pages) != 0 || len(subs) != 1 || subs[0].RevisionID != 950 || subs[0].PartID != 601 || subs[0].Title != "Follow Up" || !subs[0].Looped || subs[0].Required {
		t.Fatalf("pages %v, subs %+v", pages, subs)
	}
	if len(body) != 2 {
		t.Fatalf("body: %+v", body)
	}
	q := body[0]
	if q.Kind != "question" || q.ID != 201 || q.Name != "Program" || q.Question.Type != "List" || q.Question.Format != "Radio List (single)" ||
		q.Question.Answer != "Required" || q.Question.ListID != 301 || q.Question.ListName != "Programs" || len(q.Question.Conditions) != 1 || q.Question.Conditions[0] != 401 {
		t.Fatalf("question: %+v %+v", q, q.Question)
	}
	sec := body[1]
	if sec.Kind != "section" || sec.ID != 110 || sec.Name != "A" || len(sec.Children) != 2 {
		t.Fatalf("section: %+v", sec)
	}
	comp := sec.Children[0]
	if comp.Kind != "composite" || comp.ID != 120 || len(comp.Children) != 1 {
		t.Fatalf("composite: %+v", comp)
	}
	// A licensed template's question: no edit link, its ID from the Show Detail link.
	if k := comp.Children[0]; k.ID != 202 || !k.Question.Key || k.Name != "Where?" || k.Question.Type != "Text" {
		t.Fatalf("key question: %+v %+v", k, k.Question)
	}
	s := sec.Children[1]
	if s.ID != 203 || len(s.Question.Scores) != 1 || s.Question.Scores[0] != (PenelopeQuesScore{DomainID: 501, Score: "Total", Operator: "Multiply", Weight: "2.000000"}) {
		t.Fatalf("scored: %+v %+v", s, s.Question.Scores)
	}
}

func TestPenelopePartSettings(t *testing.T) {
	group := PenelopeElement{ID: 1, Kind: "group", Name: "1"}
	applyPartSettings(&group, `<form><input type="text" name="partname" value="1"><input type="checkbox" name="radioElementSection" value="floatSection" checked>
		<input type="text" name="sectionwidth" value="50"><input type="checkbox" name="displayradio" value="yes"><input type="checkbox" name="showtotals" value="yes" checked>
		<input type="checkbox" name="numberpart" value="yes" checked><select name="kpartnumberingid"><option value="1">(1) (2) (3)</option><option value="3" selected>1. 2. 3.</option></select>
		<input type="text" name="blocktitle" value="Contact Information:"><input type="hidden" name="blockheadertext" value="&lt;p&gt;Hello&lt;/p&gt;"></form>`)
	if group.Title != "Contact Information:" || !group.Float || group.Width != 50 || group.DisplayRadio || !group.ShowTotals || group.NumberFormat != "1. 2. 3." || group.Header != "<p>Hello</p>" {
		t.Fatalf("group: %+v", group)
	}
	sec := PenelopeElement{ID: 2, Kind: "section"}
	applyPartSettings(&sec, `<input type="radio" name="radioElementSection" value="noneSection"><input type="radio" name="radioElementSection" value="pageBreakBeforeSection" checked><input name="sectionwidth" value="-2147483648">`)
	if !sec.PageBreak || sec.Float || sec.Width != 0 {
		t.Fatalf("section: %+v", sec)
	}

	q := PenelopeElement{ID: 3, Kind: "question", Question: &PenelopeQuestion{Type: "List"}}
	applyPartSettings(&q, `<input name="partname" value="Program"><input type="radio" name="quesListGroupOption" value="1"><input type="radio" name="quesListGroupOption" value="2" checked>
		<input type="hidden" name="listGrpOpt1" value="-2147483648"><select name="listGrpOpt2"><option value="-1">-Select-</option><option value="77" selected>Yes/No</option></select>
		<select name="kPartQuesFormatID"><option>-Select-</option><option selected>Drop down (single)</option></select><input type="checkbox" name="quesUseOther" value="yes" checked>
		<select name="kPartQuesAnsID"><option>Optional</option><option selected>Required with N/A</option></select><input type="checkbox" name="hideNA" value="no" checked>
		<select name="kPartQuesCommTypeID"><option>None</option><option selected>Short Text</option></select><input name="quesCommText" value="Why?">
		<input name="quesHelpText" value="Pick one"><input type="checkbox" name="quesInline" value="yes" checked>`)
	qq := q.Question
	if qq.ListID != 77 || qq.ListName != "Yes/No" || qq.Format != "Drop down (single)" || !qq.UseOther || qq.Answer != "Required with N/A" || !qq.HideNA ||
		qq.CommentType != "Short Text" || qq.CommentLabel != "Why?" || qq.Help != "Pick one" || !qq.Inline {
		t.Fatalf("question: %+v", qq)
	}
	d := PenelopeElement{ID: 4, Kind: "question", Question: &PenelopeQuestion{Type: "Date"}}
	applyPartSettings(&d, `<input type="checkbox" name="allowFutureDate" value="yes"><select name="kPartQuesFormatID"><option selected>Date input with age in years</option></select>`)
	if !d.Question.NoFutureDates || d.Question.Format != "Date input with age in years" {
		t.Fatalf("date: %+v", d.Question)
	}
}

func TestPenelopeOtherScreens(t *testing.T) {
	sigs, header, footer := parseSignatures(`<div class="cbb"><h2>Header</h2><h6><a>Edit</a></h6><div>No header defined</div></div>
		<div class="cbb"><h2>Signature List</h2><table id="tableSigListID"><tr><td>Type</td><td>Text</td><td>Name Format</td><td>Location</td><td></td></tr>
		<tr><td>Individual</td><td><a>Signature of Client</a></td><td>Last Name, First Name</td><td>Row 1 on the left side</td><td></td></tr>
		<tr><td>User</td><td><a>Worker</a></td><td>First Name Last Name</td><td>Row 1 on the right side</td><td></td></tr></table></div>
		<div class="cbb"><h2>Footer</h2><div>Thank you</div></div>`)
	if header != "" || footer != "Thank you" || len(sigs) != 2 || sigs[0].Text != "Signature of Client" || sigs[0].Row != 1 || sigs[0].Right || !sigs[1].Right {
		t.Fatalf("signatures %+v %q %q", sigs, header, footer)
	}

	c := parseCondition(9, `<div class="topTabOptions"><h3>Show more</h3></div><table class="tableSingle formatTable"><tr><td class="title">Question</td><td>Citizen?</td></tr>
		<tr><td class="title">Rule</td><td>Any criteria is met</td></tr></table>
		<table id="criteriaTableID"><tr><td>Criteria</td><td></td></tr><tr><td><a>Response is Equals No</a></td><td></td></tr></table>
		<table id="appliedTableID"><tr><td>Rule</td><td></td></tr><tr><td>Show Place [Question]</td><td></td></tr></table>`)
	if c.Name != "Show more" || c.Question != "Citizen?" || c.Rule != "Any criteria is met" || len(c.Criteria) != 1 || c.Criteria[0] != "Response is Equals No" || c.Actions[0] != "Show Place [Question]" {
		t.Fatalf("condition %+v", c)
	}

	l := parseList(5, `<div class="topTabOptions"><h3>Agree</h3></div><table class="formatTable"><tr><td class="title">Score List</td><td>Yes</td></tr><tr><td class="title">Number of Columns</td><td>2</td></tr></table>
		<table id="tableActiveID"><tr><td>Name</td><td>Score</td><td>Default Answer</td><td></td></tr><tr><td><a>No</a></td><td>0.00</td><td>No</td></tr><tr><td><a>Yes</a></td><td>1.00</td><td>Yes</td></tr></table>`)
	if l.Name != "Agree" || !l.Scored || l.Columns != 2 || len(l.Values) != 2 || l.Values[1] != (PenelopeListValue{Name: "Yes", Default: true, Score: "1.00"}) {
		t.Fatalf("list %+v", l)
	}

	st := parseStages(`<div>Initial Stage of "Visit"</div><div>Progress Stage of "Visit"</div><div>Mood [Question] will only be shown for this stage</div><div>Close Stage of "Visit"</div>`)
	if len(st) != 3 || len(st[1].Rules) != 1 || st[1].Rules[0] != "Mood [Question] will only be shown for this stage" {
		t.Fatalf("stages %+v", st)
	}

	rev := pickRevision(`<div class="ribbonElemDiv" onclick="setAndLoadDocRev(12, false);"><div><span>2024/1/2</span><br/>Rev 2 of 2</div></div>
		<div class="ribbonElemDiv" onclick="setAndLoadDocRev(11, false);"><div><span>2023/1/2</span><br/>Current</div></div>`)
	if rev != 11 {
		t.Fatalf("revision %d", rev)
	}

	docs := parseDocList(`<table><tr><td>Title</td><td>Class</td></tr><tr><td><a href="/documentControl?actionType=viewDoc&kDocMastID=7">Intake</a></td><td>Form</td><td>Health</td></tr>
		<tr><td><a href="/documentControl?actionType=viewDoc&kDocMastID=8">Welcome</a></td><td>Letter</td><td></td></tr></table>`)
	if len(docs) != 2 || docs[0] != (PenelopeDocInfo{ID: 7, Title: "Intake", Class: "Form", Category: "Health"}) || docs[1].Class != "Letter" {
		t.Fatalf("docs %+v", docs)
	}
}

// A fake Penelope: the document list, one document with one question, and a record of every request.
func fakePenelope(t *testing.T) (*httptest.Server, *[]string) {
	var mu sync.Mutex
	var seen []string
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		act := r.URL.Query().Get("actionType")
		mu.Lock()
		seen = append(seen, r.Method+" "+act)
		mu.Unlock()
		if r.Header.Get("Cookie") != "JSESSIONID=abc" {
			w.Write([]byte(`<form><input type="password" name="j_password"></form>`))
			return
		}
		tab := map[string]bool{"tabDocRevComponent": true, "ajaxDocRevTimeList": true, "tabDocRevSig": true, "tabDocRevStageRules": true}
		if tab[act] && (r.Method != "POST" || !strings.Contains(r.Header.Get("Referer"), "kDocMastID=7")) {
			w.Write([]byte("You are not authorized to view this component outside of its containing page"))
			return
		}
		switch act {
		case "ajaxSearchDocList":
			w.Write([]byte(`<table><tr><td><a href="/documentControl?actionType=viewDoc&kDocMastID=7">Intake</a></td><td>Form</td></tr></table>`))
		case "viewDoc":
			w.Write([]byte(`<script>var curKDocID = 0;</script><table><tr><td class="title">Description</td><td>First visit</td></tr></table>`))
		case "ajaxDocRevTimeList":
			w.Write([]byte(`<div class="ribbonElemDiv" onclick="setAndLoadDocRev(70, false);"><div>Current</div></div>`))
		case "editDoc":
			w.Write([]byte(`<input name="doctitle" value="Intake"><input name="docshort" value="INT">`))
		case "editDocRev":
			w.Write([]byte(`<input type="checkbox" name="docisexternal" value="yes" checked>`))
		case "tabDocRevComponent":
			w.Write([]byte(`<div id="divPageContentID"><table class="partQuesTable"><tr><td><a href="javascript:x('/documentControl?actionType=editPart&kPartID=5&kDocIDForQues=70')" title="Question: Name">Name</a></td></tr></table>
				<table class="partQuesContentTable"><tr><td><table><tr><td class="title">Question Type</td><td>Text</td></tr></table></td></tr></table></div>`))
		case "editPart":
			w.Write([]byte(`<input name="partname" value="Full name"><select name="kPartQuesAnsID"><option selected>Required</option></select>`))
		default:
			w.Write([]byte(`<div></div>`))
		}
	}))
	return srv, &seen
}

func TestPenelopeRead(t *testing.T) {
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	resetDatabase()
	defer resetDatabase()
	srv, seen := fakePenelope(t)
	defer srv.Close()
	oldHTTP := penelopeHTTP
	penelopeHTTP = srv.Client()
	penelopeHTTP.CheckRedirect = oldHTTP.CheckRedirect
	defer func() { penelopeHTTP = oldHTTP; penelopeNow = nil }()

	if _, _, err := signInPenelope(srv.URL, "Cookie: JSESSIONID=old"); err == nil {
		t.Fatal("a signed-out cookie should be refused")
	}
	s, n, err := signInPenelope(srv.URL, "Cookie: JSESSIONID=abc")
	if err != nil || n != 1 {
		t.Fatalf("sign in: %d %v", n, err)
	}
	if _, err := s.get("deletePart&kPartID=5", 7); err == nil {
		t.Fatal("a screen that isn't read-only must never be requested")
	}

	d, err := readPenelopeDoc(s, 7)
	if err != nil {
		t.Fatal(err)
	}
	if d.Title != "Intake" || d.ShortTitle != "INT" || d.Description != "First visit" || !d.ClientFacing || d.RevisionID != 70 || len(d.Body) != 1 || len(d.Problems) != 0 {
		t.Fatalf("doc: %+v", d)
	}
	if q := d.Body[0]; q.Name != "Full name" || q.Question.Type != "Text" || q.Question.Answer != "Required" {
		t.Fatalf("question: %+v %+v", q, q.Question)
	}
	for _, r := range *seen {
		if act := strings.Fields(r)[1]; !penelopeReadActions[act] {
			t.Fatalf("requested %s", r)
		}
	}

	// Kept, translated, and its designs left off the Forms page.
	if err := saveRead(s.Site, d); err != nil {
		t.Fatal(err)
	}
	if err := insertConnection(database(), storedConnection{Connection: Connection{ID: "c1", Name: "Test", ClientIDHint: "x", CreatedAt: nowISO()}, ClientID: "x"}); err != nil {
		t.Fatal(err)
	}
	mine, _ := saveDesign("", "c1", json.RawMessage(`{"name":"Mine","sections":[]}`))
	migrated, _ := saveDesign("", "c1", json.RawMessage(`{"name":"Intake","sections":[]}`))
	if err := saveTranslation(s.Site, 7, PenelopeTranslation{Readiness: "ready", Designs: []PenelopeDesign{{DesignID: migrated.ID, Role: "main", Name: "Intake"}}, FieldMap: map[string]string{"5": "g1"}}); err != nil {
		t.Fatal(err)
	}
	list, _ := listDesigns()
	if len(list) != 1 || list[0].ID != mine.ID {
		t.Fatalf("the Forms page should list only its own designs: %+v", list)
	}
	if _, err := addMade(migrated.ID, "c1", 321, "fg"); err != nil {
		t.Fatal(err)
	}
	st, err := storedOne(s.Site, 7)
	if err != nil || st.Doc == nil || st.Translation.Readiness != "ready" || st.Translation.FieldMap["5"] != "g1" || len(st.Made) != 1 || st.Made[0].FormID != 321 {
		t.Fatalf("stored: %+v %v", st, err)
	}
	if err := saveTranslation(s.Site, 8, PenelopeTranslation{}); err == nil {
		t.Fatal("translating a document that wasn't read should fail")
	}
}

func TestPenelopeSite(t *testing.T) {
	for in, want := range map[string]string{"org.athena-ca.com": "https://org.athena-ca.com", "https://org.athena-ca.com/documentControl?x=1": "https://org.athena-ca.com"} {
		if got, err := validPenelopeSite(in); err != nil || got != want {
			t.Errorf("%q → %q %v", in, got, err)
		}
	}
	if _, err := validPenelopeSite("http://org.athena-ca.com"); err == nil {
		t.Error("http should be refused")
	}

}

func TestPenelopeRecords(t *testing.T) {
	t.Setenv("APRICOT_TOOLKIT_DATA", t.TempDir())
	resetDatabase()
	defer resetDatabase()
	fields := parseRecordFields(`<select name="comboDataQueryKey"><option value="">-Select-</option>
		<optgroup label="Profile"><option value="1_10">Date of Birth</option><option value="1_2">First Name</option></optgroup>
		<optgroup label="User Defined"><option value="1_77">Child's Date of Birth</option></optgroup></select>`)
	if len(fields) != 3 || fields[0] != (PenelopeRecordField{Key: "1_10", Name: "Date of Birth", Group: "Profile"}) || fields[2].Group != "User Defined" || fields[2].Name != "Child's Date of Birth" {
		t.Fatalf("fields %+v", fields)
	}
	site := "https://p.example"
	if err := setRecordDesign(site, "Individual", "d1"); err == nil {
		t.Fatal("a record that wasn't read can't have a design")
	}
	if err := saveRecord(site, &PenelopeRecord{Name: "Individual", Fields: fields, ReadAt: nowISO()}); err != nil {
		t.Fatal(err)
	}
	if err := insertConnection(database(), storedConnection{Connection: Connection{ID: "c1", Name: "Test", ClientIDHint: "x", CreatedAt: nowISO()}, ClientID: "x"}); err != nil {
		t.Fatal(err)
	}
	d, _ := saveDesign("", "c1", json.RawMessage(`{"name":"Person","sections":[]}`))
	if err := setRecordDesign(site, "Individual", d.ID); err != nil {
		t.Fatal(err)
	}
	if err := setRecordForm(site, "Individual", "c1", 130); err != nil {
		t.Fatal(err)
	}
	list, err := penelopeRecords(site, "c1")
	if err != nil || len(list) != 1 || list[0].Record == nil || len(list[0].Record.Fields) != 3 || list[0].DesignID != d.ID || list[0].FormID != 130 {
		t.Fatalf("records %+v %v", list, err)
	}
	other, _ := penelopeRecords(site, "c2")
	if other[0].FormID != 0 {
		t.Fatal("a picked form belongs to its connection")
	}
	if forms, _ := listDesigns(); len(forms) != 0 {
		t.Fatalf("the record's design belongs to the migration, not the Forms page: %+v", forms)
	}
	if !looksSignedOut(`<html><script type="text/javascript">top.location.href = "/sessionTimeout.html";</script></html>`) {
		t.Fatal("Penelope's session timeout page means signed out")
	}
}
