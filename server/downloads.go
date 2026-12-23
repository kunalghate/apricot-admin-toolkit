package main

// Download files from records: the opposite of attaching. Read-only in Apricot.
//
//   1. check: list the chosen records (500 a page; the list has each file's name, size and date added),
//      work out where every file goes, and write that plan to a file in the data folder. The page
//      polls for progress, then shows the counts and the first paths.
//   2. start: the plan becomes a job (kind "download"), one item per file, run by the usual job loop:
//      pause, resume, retry and the job page work as for every job.
//
// Names are made safe for Mac, Windows and file servers alike (safePart), so a folder copied from one
// to the other still works. Design: docs/design/download-files.md.

import (
	"bufio"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	// Records per page. Forms with more than dlBigForm records are listed dlBigPage at a time (the most
	// Apricot gives): half the requests. Smaller forms keep smaller pages, so more of them can be asked
	// for at once.
	dlPageSize = 500
	dlBigPage  = 1000
	dlBigForm  = 10_000
	// Up to this many records (IDs from a CSV file, parents of Tier 2 records, or the Tier 1 records whose
	// Tier 2 records are wanted) are always asked for one at a time. More than that, and they're asked for
	// one at a time only while that's quicker than listing the whole form: see oneByOne.
	dlOneByOne = 20
	// A page of dlPageSize records takes about as long as this many requests for one record. Timed on a
	// real organization (2026-12-22): one record about 0.4 s, a page of 1,000 about 6 s.
	dlPageCost = 8
	// Requests sent at once while finding records. Apricot's "too many requests" answers are waited out.
	dlParallel  = 4
	dlMaxIDs    = 100_000
	dlSample    = 20
	dlFolderMax = 60
	dlFileMax   = 120
	dlPathMax   = 200
)

// DownloadRequest is what the page chose.
type DownloadRequest struct {
	FormID  int             `json:"formId"`
	Fields  []int           `json:"fields"`
	Tier2   []DownloadTier2 `json:"tier2"`
	Records struct {
		Kind string `json:"kind"` // all, created, changed, ids
		From string `json:"from"` // YYYY-MM-DD, both ends included
		To   string `json:"to"`
		IDs  []int  `json:"ids"`
	} `json:"records"`
	Layout string `json:"layout"` // record, field, flat
	Names  bool   `json:"names"`  // false: record IDs only
	// Fields of the chosen form that name its records ("Jane Smith 1990-04-12 (25669)"). Empty: its
	// duplicate-check fields. Other forms always use their duplicate-check fields. Without values, the
	// record name Apricot shows.
	NameFields       []int        `json:"nameFields"`
	Destination      FileLocation `json:"destination"`
	DestinationLabel string       `json:"destinationLabel"`
}

type DownloadTier2 struct {
	FormID int   `json:"formId"`
	Fields []int `json:"fields"`
}

// DownloadPlan is the Check step: progress while listing, then what the job will do.
type DownloadPlan struct {
	Done  bool   `json:"done"`
	Error string `json:"error,omitempty"`
	// Progress: what the Check is doing now ("Finding the files: Visits records"), and Listed of about
	// Expected for that step. Expected is 0 while it isn't known.
	Step     string `json:"step"`
	Listed   int    `json:"listed"`
	Expected int    `json:"expected"`

	Records  int      `json:"records"`
	Files    int      `json:"files"`
	Bytes    int64    `json:"bytes"`
	Biggest  int64    `json:"biggest"`
	NotFound []int    `json:"notFound,omitempty"` // record IDs from the CSV file that aren't on the form
	Renamed  int      `json:"renamed"`            // names with characters Windows doesn't allow, or too long
	Clashes  int      `json:"clashes"`            // two files with one name in a folder: " (2)" added
	Sample   []string `json:"sample"`
	Folder   string   `json:"folder"`                // the new folder, in full
	Free     *int64   `json:"free,omitempty"`        // free space there, when known
	Multi    int      `json:"multiFields,omitempty"` // multi-file fields chosen, which can't be downloaded
	// The kinds of files found, most files first. The page lets people pick some of them.
	Types []DownloadType `json:"types"`
}

// DownloadType is one kind of file in a Check ("PDF", "JPEG images"), told by the file name's extension.
type DownloadType struct {
	Key    string   `json:"key"`   // "pdf", "jpeg"; another extension as itself; "" for none
	Label  string   `json:"label"` // "JPEG images"
	Exts   []string `json:"exts"`  // the extensions seen, lower case with the dot: [".jpg", ".jpeg"]
	Image  bool     `json:"image,omitempty"`
	Files  int      `json:"files"`
	Bytes  int64    `json:"bytes"`
	Sample []string `json:"sample"` // up to 3 paths, as in DownloadPlan.Sample
}

// fileKinds names the usual kinds of files. Extensions not here are a kind of their own.
var fileKinds = func() map[string]DownloadType {
	m := map[string]DownloadType{}
	add := func(key, label string, image bool, exts ...string) {
		for _, e := range exts {
			m[e] = DownloadType{Key: key, Label: label, Image: image}
		}
	}
	add("pdf", "PDF", false, ".pdf")
	add("jpeg", "JPEG images", true, ".jpg", ".jpeg", ".jpe")
	add("png", "PNG images", true, ".png")
	add("gif", "GIF images", true, ".gif")
	add("heic", "HEIC photos (iPhone)", true, ".heic", ".heif")
	add("tiff", "TIFF images", true, ".tif", ".tiff")
	add("bmp", "Bitmap images", true, ".bmp")
	add("webp", "WebP images", true, ".webp")
	add("word", "Word", false, ".doc", ".docx")
	add("excel", "Excel", false, ".xls", ".xlsx")
	add("csv", "CSV", false, ".csv")
	add("powerpoint", "PowerPoint", false, ".ppt", ".pptx")
	add("text", "Text", false, ".txt", ".rtf")
	add("email", "Email", false, ".msg", ".eml")
	add("zip", "Zip", false, ".zip")
	add("audio", "Audio", false, ".mp3", ".m4a", ".wav")
	add("video", "Video", false, ".mp4", ".mov")
	return m
}()

// fileKind is a file's kind, by its name's extension (capitals ignored), and that extension.
func fileKind(name string) (DownloadType, string) {
	ext := strings.ToLower(fileExt(strings.TrimSpace(name)))
	if k, ok := fileKinds[ext]; ok {
		return k, ext
	}
	if ext == "" {
		return DownloadType{Key: "", Label: "No extension"}, ""
	}
	return DownloadType{Key: ext[1:], Label: ext + " files"}, ext
}

type dlCheck struct {
	mu      sync.Mutex
	plan    DownloadPlan
	at      time.Time
	cid     string
	req     DownloadRequest
	spec    JobSpec
	file    string // the plan's items, one JSON line each
	started bool
}

var (
	dlChecksMu sync.Mutex
	dlChecks   = map[string]*dlCheck{}
)

func dlPlanDir() string { return filepath.Join(dataDir(), "download-plans") }

// cleanDownloadPlans removes plans left from an earlier session (they're only good until the job starts).
func cleanDownloadPlans() { _ = os.RemoveAll(dlPlanDir()) }

func startDownloadCheck(cid string, req DownloadRequest) (string, error) {
	if len(req.Fields) == 0 && len(req.Tier2) == 0 {
		return "", httpErr(400, "Select at least one file field.")
	}
	if req.Destination.Kind != "computer" && req.Destination.Kind != "server" {
		return "", httpErr(400, "Select where to save the files.")
	}
	if req.Destination.Root == "" {
		return "", httpErr(400, "Select a folder.")
	}
	switch req.Layout {
	case "record", "field", "flat":
	default:
		req.Layout = "record"
	}
	if req.Records.Kind == "ids" && (len(req.Records.IDs) == 0 || len(req.Records.IDs) > dlMaxIDs) {
		return "", httpErr(400, "Paste between 1 and 100,000 record IDs.")
	}
	if req.Records.Kind == "created" || req.Records.Kind == "changed" {
		if _, err := time.Parse("2006-01-02", req.Records.From); err != nil {
			return "", httpErr(400, "Select the first date.")
		}
		if _, err := time.Parse("2006-01-02", req.Records.To); err != nil {
			return "", httpErr(400, "Select the last date.")
		}
		if req.Records.To < req.Records.From {
			return "", httpErr(400, "The last date is before the first date.")
		}
	}
	if _, err := clientFor(cid); err != nil {
		return "", err
	}
	id := newID()
	ch := &dlCheck{at: time.Now(), cid: cid, req: req}
	dlChecksMu.Lock()
	for k, v := range dlChecks { // forget plans nobody started
		if time.Since(v.at) > 12*time.Hour {
			_ = os.Remove(v.file)
			delete(dlChecks, k)
		}
	}
	dlChecks[id] = ch
	dlChecksMu.Unlock()
	go func() {
		err := ch.run(id)
		ch.mu.Lock()
		defer ch.mu.Unlock()
		if err != nil {
			_ = os.Remove(ch.file)
			var fe *FileError
			var ae *ApricotError
			switch {
			case errors.As(err, &fe):
				ch.plan.Error = fe.Msg
			case errors.As(err, &ae):
				ch.plan.Error = ae.Msg
			default:
				ch.plan.Error = fmt.Sprintf("The toolkit couldn't list the files (%v).", err)
			}
		}
		ch.plan.Done = true
	}()
	return id, nil
}

func downloadCheck(id string) (*dlCheck, error) {
	dlChecksMu.Lock()
	defer dlChecksMu.Unlock()
	ch, ok := dlChecks[id]
	if !ok {
		return nil, httpErr(404, "This check has expired. Go back one step and check again.")
	}
	return ch, nil
}

func (ch *dlCheck) progress(step string, listed, expected int) {
	ch.mu.Lock()
	ch.plan.Step, ch.plan.Listed, ch.plan.Expected = step, listed, expected
	ch.mu.Unlock()
}

// dlCounter counts one step of the Check. add is an onPage function: got more, of total (0: unknown).
type dlCounter struct {
	ch          *dlCheck
	step        string
	done, total int
}

func (ch *dlCheck) counter(step string, total int) *dlCounter {
	ch.progress(step, 0, total)
	return &dlCounter{ch: ch, step: step, total: total}
}

func (k *dlCounter) add(got, total int) {
	k.done += got
	if total > 0 && k.total == 0 {
		k.total = total
	}
	if k.done > k.total {
		k.total = k.done
	}
	k.ch.progress(k.step, k.done, k.total)
}

// One file to save.
type dlEntry struct {
	tier2       bool
	form        string // the record's form
	recID       int
	recName     string
	parentID    int
	parentName  string
	parentFound bool
	fieldID     int
	field       string
	file        string
	size        int64
	added       time.Time
}

func (ch *dlCheck) run(id string) error {
	req := ch.req
	c, err := clientFor(ch.cid)
	if err != nil {
		return err
	}
	conn := getConnection(ch.cid)
	if conn == nil {
		return fileErr("This connection no longer exists.")
	}
	ch.progress("Reading the form", 0, 0)
	forms, err := c.forms()
	if err != nil {
		return err
	}
	formByID := map[int]FormSummary{}
	for _, f := range forms {
		formByID[f.ID] = f
	}
	top, ok := formByID[req.FormID]
	if !ok {
		return fileErr("This form isn't in Apricot any more, or this connection can't see it.")
	}

	// The file fields chosen, per form, with their labels.
	type pick struct {
		form   FormSummary
		fields []FieldInfo
		label  []FieldInfo // the fields that name its records
	}
	jobFields := []JobField{}
	multi := 0
	pickFields := func(f FormSummary, ids []int) (pick, error) {
		all, err := c.fields(f.ID)
		if err != nil {
			return pick{}, err
		}
		want := map[int]bool{}
		for _, id := range ids {
			want[id] = true
		}
		p := pick{form: f, label: labelFields(all, nil)}
		for _, fi := range all {
			if !want[fi.ID] {
				continue
			}
			if fi.TypeID == 102 {
				multi++
				continue
			}
			if fi.TypeID != 29 && fi.TypeID != 72 {
				continue
			}
			p.fields = append(p.fields, fi)
			jobFields = append(jobFields, JobField{ID: fi.ID, Label: fi.Label, ImageOnly: fi.TypeID == 72})
		}
		return p, nil
	}
	main, err := pickFields(top, req.Fields)
	if err != nil {
		return err
	}
	if len(req.NameFields) > 0 {
		all, err := c.fields(top.ID)
		if err != nil {
			return err
		}
		main.label = labelFields(all, req.NameFields)
	}
	var subs []pick
	if top.ParentFormID == 0 {
		for _, t := range req.Tier2 {
			f, ok := formByID[t.FormID]
			if !ok || f.ParentFormID != top.ID {
				continue
			}
			p, err := pickFields(f, t.Fields)
			if err != nil {
				return err
			}
			if len(p.fields) > 0 {
				subs = append(subs, p)
			}
		}
	}
	if len(main.fields) == 0 && len(subs) == 0 {
		if multi > 0 {
			return fileErr("The toolkit can't download from multi-file fields yet. Select another file field.")
		}
		return fileErr("Select at least one file field.")
	}

	// Where: a new folder in the chosen one.
	dest, err := destinationFor(req.Destination)
	if err != nil {
		return err
	}
	if n, ok, err := dest.size(req.Destination.Root); err != nil {
		return fileErr(fmt.Sprintf("The toolkit can't open this folder (%s).", plainErr(err)), "unreachable")
	} else if !ok && req.Destination.Kind == "computer" {
		_ = n
		return fileErr("This folder doesn't exist any more. Select another folder.")
	}
	if err := checkWritable(dest, req.Destination.Root); err != nil {
		return err
	}
	base, _ := safePart(fmt.Sprintf("Apricot files - %s - %s", top.Name, time.Now().Format("2006-01-02")), 100)
	folder := dest.join(req.Destination.Root, base)
	for n := 2; ; n++ {
		if _, ok, _ := dest.size(folder); !ok {
			break
		}
		folder = dest.join(req.Destination.Root, fmt.Sprintf("%s (%d)", base, n))
	}

	// The plan file.
	if err := os.MkdirAll(dlPlanDir(), 0o700); err != nil {
		return err
	}
	ch.mu.Lock()
	ch.file = filepath.Join(dlPlanDir(), id+".jsonl")
	ch.mu.Unlock()
	out, err := os.Create(ch.file)
	if err != nil {
		return err
	}
	defer out.Close()
	bw := bufio.NewWriter(out)
	enc := json.NewEncoder(bw)

	plan := DownloadPlan{Folder: folder, Multi: multi, Sample: []string{}}
	kinds := map[string]*DownloadType{}
	var kindOrder []string
	// Paths taken so far, case ignored, as 64-bit hashes: a million files take about 40 MB, not 200.
	used := map[uint64]bool{}
	pathKey := func(rel string) uint64 {
		h := fnv.New64a()
		_, _ = h.Write([]byte(strings.ToLower(rel)))
		return h.Sum64()
	}
	n := 0
	emit := func(e dlEntry) error {
		parts, renamed := dlPath(req.Layout, req.Names, e)
		rel := strings.Join(parts, "/")
		key := pathKey(rel)
		if used[key] {
			plan.Clashes++
			dir, file := "", parts[len(parts)-1]
			if len(parts) > 1 {
				dir = strings.Join(parts[:len(parts)-1], "/") + "/"
			}
			ext := fileExt(file)
			stem := strings.TrimSuffix(file, ext)
			for k := 2; ; k++ {
				rel = fmt.Sprintf("%s%s (%d)%s", dir, stem, k, ext)
				if key = pathKey(rel); !used[key] {
					break
				}
			}
		}
		used[key] = true
		if renamed {
			plan.Renamed++
		}
		info := &DownloadInfo{Form: e.form}
		if e.tier2 {
			info.ParentID, info.ParentLabel = e.parentID, e.parentName
		}
		if !e.added.IsZero() {
			info.Added = e.added.Format(time.RFC3339)
		}
		size := e.size
		it := JobItem{N: n, Path: rel, Name: e.file, Size: &size, RecordID: e.recID, RecordLabel: e.recName, FieldID: e.fieldID, Dl: info}
		n++
		plan.Files++
		plan.Bytes += e.size
		if e.size > plan.Biggest {
			plan.Biggest = e.size
		}
		if len(plan.Sample) < dlSample {
			plan.Sample = append(plan.Sample, rel)
		}
		k, ext := fileKind(e.file)
		t := kinds[k.Key]
		if t == nil {
			t = &k
			t.Exts, t.Sample = []string{}, []string{}
			kinds[k.Key] = t
			kindOrder = append(kindOrder, k.Key)
		}
		if !slices.Contains(t.Exts, ext) && ext != "" {
			t.Exts = append(t.Exts, ext)
		}
		t.Files++
		t.Bytes += e.size
		if len(t.Sample) < 3 {
			t.Sample = append(t.Sample, rel)
		}
		return enc.Encode(it)
	}

	// 1. The chosen form's records.
	filters := url.Values{}
	switch req.Records.Kind {
	case "created", "changed":
		key := "creation_time"
		if req.Records.Kind == "changed" {
			key = "mod_time"
		}
		// Both ends are needed (one alone gives no records), and the end is a moment: the day after.
		to, _ := time.Parse("2006-01-02", req.Records.To)
		filters.Set("filter["+key+"][start]", req.Records.From)
		filters.Set("filter["+key+"][end]", to.AddDate(0, 0, 1).Format("2006-01-02"))
	}
	topIsTier2 := top.ParentFormID != 0
	// The chosen Tier 1 records, for their Tier 2 records: kept only when Tier 2 forms are chosen, and
	// with their names only when names are on.
	parents := map[int]string{}
	wantParents := !topIsTier2 && len(subs) > 0
	// A Tier 2 form on its own, with names: its files wait on disk, not in memory, until the parents'
	// names are found.
	var waiting *dlWaitFile
	defer func() {
		if waiting != nil {
			waiting.remove()
		}
	}()
	parentIDs := map[int]bool{}
	recordFiles := func(r record, p pick, tier2 bool) []dlEntry {
		name := recordName(r, p.label)
		pid := toInt(r.Attributes["parent_id"])
		var list []dlEntry
		for _, f := range p.fields {
			file := strings.TrimSpace(stringify(r.Attributes[fmt.Sprintf("field_%d_name", f.ID)]))
			if file == "" {
				continue
			}
			size, _ := toInt64(r.Attributes[fmt.Sprintf("field_%d_size", f.ID)])
			added, _ := time.Parse(time.RFC3339, stringify(r.Attributes[fmt.Sprintf("field_%d_timestamp", f.ID)]))
			list = append(list, dlEntry{tier2: tier2, form: p.form.Name, recID: r.ID, recName: name, parentID: pid, fieldID: f.ID, field: f.Label, file: file, size: size, added: added})
		}
		return list
	}
	onTop := func(r record) error {
		plan.Records++
		if wantParents {
			name := ""
			if req.Names {
				name = recordName(r, main.label)
			}
			parents[r.ID] = name
		}
		for _, e := range recordFiles(r, main, topIsTier2) {
			if topIsTier2 && req.Names {
				if waiting == nil {
					var err error
					if waiting, err = newWaitFile(ch.file + ".wait"); err != nil {
						return err
					}
				}
				parentIDs[e.parentID] = true
				if err := waiting.add(e); err != nil {
					return err
				}
				continue
			}
			// With names off, a Tier 2 record's folder needs only its parent's ID, which it has.
			e.parentFound = topIsTier2
			if err := emit(e); err != nil {
				return err
			}
		}
		return nil
	}
	step1 := ch.counter(fmt.Sprintf("Finding the files: %s records", top.Name), 0)
	if req.Records.Kind == "ids" {
		found, err := c.recordsByID(top.ID, req.Records.IDs, step1.add, onTop)
		if err != nil {
			return err
		}
		for _, id := range uniqueInts(req.Records.IDs) {
			if !found[id] {
				plan.NotFound = append(plan.NotFound, id)
			}
		}
	} else if err := c.eachRecord(top.ID, filters, step1.add, onTop); err != nil {
		return err
	}

	// 2. A Tier 2 form on its own, with names: its files go under their parent records, by name. (With
	// names off they were written above: the folders need only the parents' IDs.)
	if waiting != nil {
		names := map[int]string{}
		ids := make([]int, 0, len(parentIDs))
		for id := range parentIDs {
			ids = append(ids, id)
		}
		sort.Ints(ids)
		parentName := formByID[top.ParentFormID].Name
		if parentName == "" {
			parentName = "the parent form"
		}
		ch.progress("Reading the fields of "+parentName, 0, 0)
		parentFields, err := c.fields(top.ParentFormID)
		if err != nil {
			return err
		}
		parentLabel := labelFields(parentFields, nil)
		step2 := ch.counter("Finding the parent records in "+parentName, 0)
		if _, err := c.recordsByID(top.ParentFormID, ids, step2.add, func(r record) error {
			names[r.ID] = recordName(r, parentLabel)
			return nil
		}); err != nil {
			return err
		}
		if err := waiting.each(func(e dlEntry) error {
			e.parentName, e.parentFound = names[e.parentID]
			return emit(e)
		}); err != nil {
			return err
		}
	}

	// 3. The Tier 2 forms under the chosen Tier 1 records.
	for _, p := range subs {
		if len(parents) == 0 {
			break
		}
		onSub := func(r record) error {
			pid := toInt(r.Attributes["parent_id"])
			pname, found := parents[pid]
			if !found && req.Records.Kind != "all" {
				return nil // a parent that wasn't chosen
			}
			plan.Records++
			for _, e := range recordFiles(r, p, true) {
				e.parentName, e.parentFound = pname, found
				if err := emit(e); err != nil {
					return err
				}
			}
			return nil
		}
		byParent := false
		if req.Records.Kind != "all" {
			if byParent, err = c.oneByOne(p.form.ID, len(parents)); err != nil {
				return err
			}
		}
		if byParent {
			ids := make([]int, 0, len(parents))
			for id := range parents {
				ids = append(ids, id)
			}
			sort.Ints(ids)
			step := ch.counter(fmt.Sprintf("Finding the files: %s, record by record", p.form.Name), len(ids))
			err := fetchOrdered(len(ids), func(i int) ([]record, error) {
				return c.allRecords(p.form.ID, url.Values{"filter[parent_id]": {strconv.Itoa(ids[i])}})
			}, func(_ int, recs []record) error {
				step.add(1, len(ids))
				for _, r := range recs {
					if err := onSub(r); err != nil {
						return err
					}
				}
				return nil
			})
			if err != nil {
				return err
			}
		} else {
			step := ch.counter(fmt.Sprintf("Finding the files: %s records", p.form.Name), 0)
			if err := c.eachRecord(p.form.ID, nil, step.add, onSub); err != nil {
				return err
			}
		}
	}

	if err := bw.Flush(); err != nil {
		return err
	}
	if req.Destination.Kind == "computer" {
		plan.Free = diskFree(req.Destination.Root)
	}
	plan.Types = []DownloadType{}
	for _, key := range kindOrder {
		plan.Types = append(plan.Types, *kinds[key])
	}
	sort.SliceStable(plan.Types, func(i, j int) bool { return plan.Types[i].Files > plan.Types[j].Files })

	formsUsed := []string{top.Name}
	for _, p := range subs {
		formsUsed = append(formsUsed, p.form.Name)
	}
	label := req.DestinationLabel
	if label == "" {
		label = folder
	}
	ch.mu.Lock()
	defer ch.mu.Unlock()
	plan.Step, plan.Listed, plan.Expected = ch.plan.Step, ch.plan.Listed, ch.plan.Expected
	ch.plan = plan
	ch.spec = JobSpec{
		ConnectionID: ch.cid, FormID: top.ID, FormName: top.Name, Kind: "download", Fields: jobFields,
		Location:      FileLocation{Kind: req.Destination.Kind, Root: folder, ServerID: req.Destination.ServerID},
		LocationLabel: label,
		Download: &DownloadSpec{Records: recordsInWords(req), Layout: req.Layout, Names: req.Names, Forms: formsUsed,
			Folder: folder, Local: req.Destination.Kind == "computer"},
	}
	return nil
}

// eachRecord lists a form's records: their count first (to pick the page size), the first page, then
// the rest dlParallel at a time, handed to fn in order.
func (c *ApricotClient) eachRecord(formID int, filters url.Values, onPage func(got, total int), fn func(record) error) error {
	_, count, err := c.recordsPage(formID, filters, 1, 1)
	if err != nil {
		return err
	}
	size := dlPageSize
	if count > dlBigForm {
		size = dlBigPage
	}
	recs, total, err := c.recordsPage(formID, filters, 1, size)
	if err != nil {
		return err
	}
	onPage(len(recs), total)
	for _, r := range recs {
		if err := fn(r); err != nil {
			return err
		}
	}
	if len(recs) < size {
		return nil
	}
	next := 2
	if pages := (total + size - 1) / size; pages > 2 {
		last := size
		err := fetchOrdered(pages-1, func(i int) ([]record, error) {
			recs, _, err := c.recordsPage(formID, filters, i+2, size)
			return recs, err
		}, func(_ int, recs []record) error {
			onPage(len(recs), total)
			last = len(recs)
			for _, r := range recs {
				if err := fn(r); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil || last < size {
			return err
		}
		next = pages + 1
	}
	// Without a count, or with records added while listing: one page at a time until a short one.
	for page := next; ; page++ {
		recs, _, err := c.recordsPage(formID, filters, page, size)
		if err != nil {
			return err
		}
		onPage(len(recs), total)
		for _, r := range recs {
			if err := fn(r); err != nil {
				return err
			}
		}
		if len(recs) < size {
			return nil
		}
	}
}

// allRecords lists every record that matches, for small lists (one parent's Tier 2 records).
func (c *ApricotClient) allRecords(formID int, filters url.Values) ([]record, error) {
	var out []record
	for page := 1; ; page++ {
		recs, _, err := c.recordsPage(formID, filters, page, dlPageSize)
		if err != nil {
			return nil, err
		}
		out = append(out, recs...)
		if len(recs) < dlPageSize {
			return out, nil
		}
	}
}

// oneByOne says whether asking for n of a form's records one request each is quicker than listing the
// whole form. Up to dlOneByOne always; more only when the form is much bigger (one request for its count).
func (c *ApricotClient) oneByOne(formID, n int) (bool, error) {
	if n <= dlOneByOne {
		return true, nil
	}
	_, total, err := c.recordsPage(formID, nil, 1, 1)
	if err != nil {
		return false, err
	}
	pages := (total + dlPageSize - 1) / dlPageSize
	return n <= pages*dlPageCost, nil
}

// recordsByID finds records on a form by ID: one at a time (dlParallel at once) when that's quicker,
// otherwise by listing the whole form. It returns which IDs were found.
func (c *ApricotClient) recordsByID(formID int, ids []int, onPage func(got, total int), fn func(record) error) (map[int]bool, error) {
	want := map[int]bool{}
	for _, id := range ids {
		want[id] = true
	}
	found := map[int]bool{}
	keep := func(r record) error {
		if !want[r.ID] || found[r.ID] {
			return nil
		}
		found[r.ID] = true
		return fn(r)
	}
	one, err := c.oneByOne(formID, len(want))
	if err != nil {
		return found, err
	}
	if !one {
		return found, c.eachRecord(formID, nil, onPage, keep)
	}
	list := uniqueInts(ids)
	err = fetchOrdered(len(list), func(i int) ([]record, error) {
		recs, _, err := c.recordsPage(formID, url.Values{"filter[id]": {strconv.Itoa(list[i])}}, 1, 1)
		return recs, err
	}, func(_ int, recs []record) error {
		onPage(1, len(want))
		for _, r := range recs {
			if err := keep(r); err != nil {
				return err
			}
		}
		return nil
	})
	return found, err
}

// fetchOrdered runs get(0) … get(n-1), dlParallel at a time, and hands each result to use in order, so
// what's found is the same as one at a time. At most dlParallel results wait at once. It stops at the
// first error.
func fetchOrdered[T any](n int, get func(i int) (T, error), use func(i int, v T) error) error {
	type result struct {
		v   T
		err error
	}
	results := make([]chan result, n)
	for i := range results {
		results[i] = make(chan result, 1)
	}
	slots := make(chan struct{}, dlParallel)
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		for i := 0; i < n; i++ {
			select {
			case slots <- struct{}{}:
			case <-stop:
				return
			}
			go func(i int) {
				v, err := get(i)
				results[i] <- result{v, err}
			}(i)
		}
	}()
	for i := 0; i < n; i++ {
		r := <-results[i]
		<-slots
		if r.err != nil {
			return r.err
		}
		if err := use(i, r.v); err != nil {
			return err
		}
	}
	return nil
}

func uniqueInts(in []int) []int {
	seen := map[int]bool{}
	out := []int{}
	for _, v := range in {
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}

func recordsInWords(req DownloadRequest) string {
	day := func(s string) string {
		t, err := time.Parse("2006-01-02", s)
		if err != nil {
			return s
		}
		return t.Format("2 Jan 2006")
	}
	switch req.Records.Kind {
	case "created":
		return fmt.Sprintf("Records created %s to %s", day(req.Records.From), day(req.Records.To))
	case "changed":
		return fmt.Sprintf("Records changed %s to %s", day(req.Records.From), day(req.Records.To))
	case "ids":
		return fmt.Sprintf("%d records from a list of record IDs", len(uniqueInts(req.Records.IDs)))
	}
	return "All records"
}

// ── Names ──

var winReserved = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$`)

// safePart makes one folder or file name safe everywhere: Windows, Mac, Linux and file servers, at most
// max characters. Kept: letters and digits (any language, so "José" stays), spaces, and - _ . ( ).
// Apostrophes are dropped ("O'Neil" becomes "ONeil"), slashes become "-" ("12/11/2026" becomes
// "12-11-2026"), anything else becomes a space. Spaces are collapsed; dots, spaces and hyphens are trimmed
// from both ends (a leading dot hides a file on Mac and Linux, a leading hyphen reads as an option in a
// terminal). Windows' reserved names (CON, NUL, COM1...) get "_" in front. It reports whether the name changed.
func safePart(s string, max int) (string, bool) {
	orig := strings.Join(strings.Fields(s), " ")
	var b strings.Builder
	for _, r := range s {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.Is(unicode.Mn, r):
			b.WriteRune(r)
		case strings.ContainsRune("-_.() ", r):
			b.WriteRune(r)
		case r == '/' || r == '\\':
			b.WriteRune('-')
		case strings.ContainsRune("'`\u2018\u2019", r):
			// dropped
		default:
			b.WriteRune(' ')
		}
	}
	out := strings.Join(strings.Fields(b.String()), " ")
	out = manyDashes.ReplaceAllString(out, "-")
	out = strings.Trim(out, ". -")
	if winReserved.MatchString(out) {
		out = "_" + out
	}
	if utf8.RuneCountInString(out) > max {
		out = strings.Trim(string([]rune(out)[:max]), ". -")
	}
	return out, out != orig
}

var manyDashes = regexp.MustCompile(`-{2,}`)

// fileExt is a file name's extension with its dot, when it looks like one.
func fileExt(name string) string {
	ext := filepath.Ext(name)
	if len(ext) < 2 || len(ext) > 10 || strings.ContainsAny(ext, " ") {
		return ""
	}
	return ext
}

// safeFile keeps a file name's extension and shortens the rest to fit max.
func safeFile(name string, max int) (string, bool) {
	ext := fileExt(name)
	stem := strings.TrimSuffix(name, ext)
	// The extension: letters and digits only, after its dot.
	cleanExt := ""
	if e := strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return -1
	}, strings.TrimPrefix(ext, ".")); e != "" {
		cleanExt = "." + e
	}
	extChanged := cleanExt != ext
	room := max - utf8.RuneCountInString(cleanExt)
	if room < 10 {
		room = 10
	}
	cleanStem, stemChanged := safePart(stem, room)
	if cleanStem == "" {
		cleanStem = "file"
	}
	return cleanStem + cleanExt, extChanged || stemChanged
}

// Field types whose values make sense in a folder name: Text, Numeric, Name, Date and two more simple ones.
// Not SSN, email or phone, and never a secure field (the API user can't read it anyway).
var labelTypes = map[int]bool{1: true, 2: true, 5: true, 7: true, 17: true, 30: true}

// labelFields is the fields that name a form's records: the IDs asked for, in that order, or else its
// duplicate-check fields (at most 3).
func labelFields(all []FieldInfo, ids []int) []FieldInfo {
	ok := func(f FieldInfo) bool { return labelTypes[f.TypeID] && !f.Secure }
	var out []FieldInfo
	if len(ids) > 0 {
		byID := map[int]FieldInfo{}
		for _, f := range all {
			byID[f.ID] = f
		}
		for _, id := range ids {
			if f, found := byID[id]; found && ok(f) {
				out = append(out, f)
			}
		}
		return out
	}
	for _, f := range all {
		if f.DuplicateCheck && f.Active && ok(f) && len(out) < 3 {
			out = append(out, f)
		}
	}
	return out
}

// recordName is a record's values in the naming fields, joined by spaces: "Jane Smith 1990-04-12". Without
// any, the record name Apricot shows (which can be the record ID).
func recordName(r record, fields []FieldInfo) string {
	var parts []string
	for _, f := range fields {
		var v string
		if f.TypeID == 5 {
			var name []string
			for _, k := range []string{"first", "middle", "last"} {
				if s := strings.TrimSpace(stringify(r.Attributes[fmt.Sprintf("field_%d_%s", f.ID, k)])); s != "" {
					name = append(name, s)
				}
			}
			v = strings.Join(name, " ")
		} else {
			v = strings.TrimSpace(stringify(r.Attributes[fmt.Sprintf("field_%d", f.ID)]))
		}
		if f.TypeID == 17 && strings.HasPrefix(v, "0000") {
			v = ""
		}
		if v != "" {
			parts = append(parts, v)
		}
	}
	if len(parts) == 0 {
		return strings.TrimSpace(stringify(r.Attributes["name"]))
	}
	return strings.Join(parts, " ")
}

// recLabel: "Jane Smith (25669)", or the ID alone when names are off or the record is named by its ID.
func recLabel(id int, name string, names bool) string {
	ids := strconv.Itoa(id)
	if !names || name == "" || name == ids {
		return ids
	}
	return name + " (" + ids + ")"
}

// recPrefix: "25669 Jane Smith", for names that must say which record outside their folder.
func recPrefix(id int, name string, names bool) string {
	ids := strconv.Itoa(id)
	if !names || name == "" || name == ids {
		return ids
	}
	return ids + " " + name
}

// dlPath is where one file goes under the job's folder, as path parts, by layout:
//
//	record: Jane Smith (25669)/Consent Form/25669 Jane Smith - 2026-03-04 consent.pdf
//	        Jane Smith (25669)/Visits/2026-05-01 (16307)/Visit Notes/25669 Jane Smith - 16307 2026-05-01 - 2026-05-01 notes.pdf
//	field:  Consent Form/25669 Jane Smith - consent.pdf
//	        Visits - Visit Notes/25669 Jane Smith - 16307 2026-05-01 - notes.pdf
//	flat:   25669 Jane Smith - Consent Form - consent.pdf
//	        16307 2026-05-01 - Visits - Visit Notes - notes.pdf (the parent is in files.csv)
func dlPath(layout string, names bool, e dlEntry) ([]string, bool) {
	renamed := false
	folder := func(s string) string {
		out, ch := safePart(s, dlFolderMax)
		if out == "" {
			out = "_"
		}
		renamed = renamed || ch
		return out
	}
	file := func(prefix, name string) string {
		// The prefix is ours; only the file's own name counts as renamed when it changes.
		_, ch := safeFile(name, dlFileMax)
		renamed = renamed || ch
		clean, _ := safeFile(prefix+name, dlFileMax)
		return clean
	}
	parent := func() string {
		if !e.parentFound {
			return fmt.Sprintf("No parent record (%d)", e.parentID)
		}
		return recLabel(e.parentID, e.parentName, names)
	}
	parentPrefix := func() string {
		if !e.parentFound {
			return strconv.Itoa(e.parentID)
		}
		return recPrefix(e.parentID, e.parentName, names)
	}
	date := ""
	if !e.added.IsZero() {
		date = e.added.Format("2006-01-02") + " "
	}
	rec := recPrefix(e.recID, e.recName, names)
	var parts []string
	switch layout {
	case "field":
		if e.tier2 {
			parts = []string{folder(e.form + " - " + e.field), file(parentPrefix()+" - "+rec+" - ", e.file)}
		} else {
			parts = []string{folder(e.field), file(rec+" - ", e.file)}
		}
	case "flat":
		if e.tier2 {
			parts = []string{file(rec+" - "+e.form+" - "+e.field+" - ", e.file)}
		} else {
			parts = []string{file(rec+" - "+e.field+" - ", e.file)}
		}
	default:
		// The file name says whose it is too, so it still does when copied out of its folder.
		if e.tier2 {
			parts = []string{folder(parent()), folder(e.form), folder(recLabel(e.recID, e.recName, names)), folder(e.field), file(parentPrefix()+" - "+rec+" - "+date, e.file)}
		} else {
			parts = []string{folder(recLabel(e.recID, e.recName, names)), folder(e.field), file(rec+" - "+date, e.file)}
		}
	}
	// Keep the whole path short enough for File Explorer and zip tools: shorten the file name first.
	total := len(parts) - 1
	for _, p := range parts {
		total += utf8.RuneCountInString(p)
	}
	if over := total - dlPathMax; over > 0 {
		last := parts[len(parts)-1]
		ext := fileExt(last)
		stem := []rune(strings.TrimSuffix(last, ext))
		keep := len(stem) - over
		if keep < 12 {
			keep = 12
		}
		if keep < len(stem) {
			parts[len(parts)-1] = strings.TrimRight(string(stem[:keep]), ". ") + ext
			renamed = true
		}
	}
	return parts, renamed
}

// dlWaitFile holds a Check's files on disk while something else is found first (a Tier 2 form's
// parents), so a million of them don't sit in memory.
type dlWaitFile struct {
	path string
	f    *os.File
	w    *bufio.Writer
	enc  *json.Encoder
}

type dlWaiting struct {
	Tier2    bool      `json:"t,omitempty"`
	Form     string    `json:"fo"`
	RecID    int       `json:"r"`
	RecName  string    `json:"rn"`
	ParentID int       `json:"p"`
	FieldID  int       `json:"fi"`
	Field    string    `json:"fl"`
	File     string    `json:"f"`
	Size     int64     `json:"s"`
	Added    time.Time `json:"a"`
}

func newWaitFile(path string) (*dlWaitFile, error) {
	f, err := os.Create(path)
	if err != nil {
		return nil, err
	}
	w := bufio.NewWriter(f)
	return &dlWaitFile{path: path, f: f, w: w, enc: json.NewEncoder(w)}, nil
}

func (wf *dlWaitFile) add(e dlEntry) error {
	return wf.enc.Encode(dlWaiting{Tier2: e.tier2, Form: e.form, RecID: e.recID, RecName: e.recName, ParentID: e.parentID, FieldID: e.fieldID, Field: e.field, File: e.file, Size: e.size, Added: e.added})
}

// each reads the files back, in the order they were added.
func (wf *dlWaitFile) each(fn func(dlEntry) error) error {
	if err := wf.w.Flush(); err != nil {
		return err
	}
	if _, err := wf.f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	dec := json.NewDecoder(bufio.NewReader(wf.f))
	for {
		var x dlWaiting
		if err := dec.Decode(&x); err == io.EOF {
			return nil
		} else if err != nil {
			return err
		}
		if err := fn(dlEntry{tier2: x.Tier2, form: x.Form, recID: x.RecID, recName: x.RecName, parentID: x.ParentID, fieldID: x.FieldID, field: x.Field, file: x.File, size: x.Size, added: x.Added}); err != nil {
			return err
		}
	}
}

func (wf *dlWaitFile) remove() {
	wf.f.Close()
	os.Remove(wf.path)
}

// ── Starting the job ──

// startJob starts the download. types: the kinds of files to download (DownloadType.Key); nil for all.
func (ch *dlCheck) startJob(limit int, types []string) (JobSummary, error) {
	ch.mu.Lock()
	if !ch.plan.Done || ch.plan.Error != "" {
		ch.mu.Unlock()
		return JobSummary{}, httpErr(400, "The check isn't finished.")
	}
	if ch.started {
		ch.mu.Unlock()
		return JobSummary{}, httpErr(400, "This download has started already. Open it from Jobs.")
	}
	if ch.plan.Files == 0 {
		ch.mu.Unlock()
		return JobSummary{}, httpErr(400, "There are no files to download.")
	}
	spec, total, file := ch.spec, ch.plan.Files, ch.file
	var keep map[string]bool // nil: every kind
	if types != nil {
		keep = map[string]bool{}
		for _, k := range types {
			keep[k] = true
		}
		total = 0
		var labels []string
		for _, t := range ch.plan.Types {
			if keep[t.Key] {
				total += t.Files
				labels = append(labels, t.Label)
			}
		}
		if total == 0 {
			ch.mu.Unlock()
			return JobSummary{}, httpErr(400, "Select at least one kind of file.")
		}
		if total == ch.plan.Files {
			keep = nil // every kind found was chosen
		} else if spec.Download != nil {
			d := *spec.Download
			d.Types = labels
			spec.Download = &d
		}
	}
	ch.started = true
	ch.mu.Unlock()
	conn := getConnection(ch.cid)
	if conn == nil {
		return JobSummary{}, fileErr("This connection no longer exists.")
	}
	f, err := os.Open(file)
	if err != nil {
		return JobSummary{}, fileErr("This check has expired. Go back one step and check again.")
	}
	defer func() {
		f.Close()
		_ = os.Remove(file)
	}()
	meta := jobMeta{ID: newJobID(), CreatedAt: nowISO(), State: "ready", ConnectionName: conn.Name, OrgID: deref(conn.OrgID)}
	j, err := insertJobItems(meta, spec, total, func(add func(JobItem) error) error {
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 64*1024), 4<<20)
		n := 0
		for sc.Scan() {
			var it JobItem
			if err := json.Unmarshal(sc.Bytes(), &it); err != nil {
				return err
			}
			if keep != nil {
				if k, _ := fileKind(it.Name); !keep[k.Key] {
					continue
				}
			}
			it.N = n
			n++
			if err := add(it); err != nil {
				return err
			}
		}
		return sc.Err()
	})
	if err != nil {
		ch.mu.Lock()
		ch.started = false
		ch.mu.Unlock()
		return JobSummary{}, err
	}
	j.start(limit)
	return j.summary(), nil
}

// ── Running: one file ──

type readTracker struct {
	r   io.Reader
	err error
}

func (t *readTracker) Read(p []byte) (int, error) {
	n, err := t.r.Read(p)
	if err != nil && err != io.EOF {
		t.err = err
	}
	return n, err
}

func (j *job) processDownload(item JobItem) (ItemResult, error) {
	done := func(status, message string) (ItemResult, error) {
		return ItemResult{N: item.N, Status: status, Message: message, At: nowISO()}, nil
	}
	loc := j.spec.Location
	d, err := destinationFor(loc)
	if err != nil {
		return ItemResult{}, err
	}
	final := d.join(append([]string{loc.Root}, strings.Split(item.Path, "/")...)...)
	cantSave := func(err error) error {
		return &systemicError{msg: fmt.Sprintf("The toolkit can't save files in %s (%s).", loc.Root, plainErr(err))}
	}

	// Already saved by an earlier try: the same size at the same place.
	if n, ok, err := d.size(final); err != nil {
		return ItemResult{}, cantSave(err)
	} else if ok && item.Size != nil && n == *item.Size {
		return done("already", "")
	}

	c, err := clientFor(j.spec.ConnectionID)
	if err != nil {
		return ItemResult{}, err
	}
	body, err := c.downloadAttachment(item.RecordID, item.FieldID)
	if err != nil {
		var ae *ApricotError
		if errors.As(err, &ae) && ae.Status == 404 {
			return done("skipped", "The file isn't on this record in Apricot any more.")
		}
		return ItemResult{}, err
	}
	defer body.Close()
	if err := d.mkdirAll(d.dir(final)); err != nil {
		return ItemResult{}, cantSave(err)
	}
	part := final + ".part"
	src := &readTracker{r: body}
	n, err := d.writeFile(part, src)
	if err != nil || src.err != nil {
		_ = d.remove(part)
		if src.err != nil {
			return ItemResult{}, &ApricotError{Status: 0, Detail: src.err.Error(), Msg: "The connection to Apricot dropped during a download."}
		}
		return ItemResult{}, cantSave(err)
	}
	if item.Size != nil && *item.Size > 0 && n < *item.Size && j.imageField(item.FieldID) {
		// Seen in the Sandbox (17 Dec 2026): for some Image fields the API sends a preview about 100 pixels
		// wide, and no option asks for the original. A preview saved under the original's name would mislead.
		_ = d.remove(part)
		return done("skipped", fmt.Sprintf("Apricot's API sends only a small preview of this image (%s of %s). Download it from the record in Apricot.", formatBytes(n), formatBytes(*item.Size)))
	}
	if item.Size != nil && *item.Size > 0 && n != *item.Size {
		_ = d.remove(part)
		return done("failed", fmt.Sprintf("Apricot sent %s, but the record lists %s. Try it again.", formatBytes(n), formatBytes(*item.Size)))
	}
	// The date goes on before the rename (which keeps it): ShareFile takes it with the upload.
	if item.Dl != nil && item.Dl.Added != "" {
		if t, err := time.Parse(time.RFC3339, item.Dl.Added); err == nil {
			_ = d.setTime(part, t)
		}
	}
	if err := d.rename(part, final); err != nil {
		_ = d.remove(part)
		return ItemResult{}, cantSave(err)
	}
	return done("verified", "")
}

// imageField reports whether a field of the job is an Image field.
func (j *job) imageField(id int) bool {
	for _, f := range j.spec.Fields {
		if f.ID == id {
			return f.ImageOnly
		}
	}
	return false
}

func formatBytes(n int64) string {
	switch {
	case n >= 1<<30:
		return fmt.Sprintf("%.1f GB", float64(n)/(1<<30))
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%.0f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%d bytes", n)
}

// ── The list of files ──

// writeFileList saves files.csv at the top of the job's folder: every file, where it went, and how it
// went. Written whenever the job stops, so it's there after a test or a pause too.
func (j *job) writeFileList() {
	j.mu.Lock()
	loc, id := j.spec.Location, j.meta.ID
	saved := j.counts["verified"] + j.counts["already"]
	labels := map[int]string{}
	for _, f := range j.spec.Fields {
		labels[f.ID] = f.Label
	}
	j.mu.Unlock()
	if saved == 0 {
		return
	}
	d, err := destinationFor(loc)
	if err != nil {
		return
	}
	pr, pw := io.Pipe()
	go func() {
		pw.CloseWithError(writeFileListCSV(pw, id, labels))
	}()
	p := d.join(loc.Root, "files.csv")
	if _, err := d.writeFile(p+".part", pr); err != nil {
		_ = pr.CloseWithError(err)
		_ = d.remove(p + ".part")
		fmt.Println("  The toolkit couldn't save the list of files:", err)
		return
	}
	if err := d.rename(p+".part", p); err != nil {
		fmt.Println("  The toolkit couldn't save the list of files:", err)
	}
}

var fileListHeader = []string{"Record ID", "Record name", "Form", "Parent record ID", "Parent record name", "Field", "File name", "Saved as", "Size (bytes)", "Added to Apricot", "Result"}

func writeFileListCSV(w io.Writer, jobID string, labels map[int]string) error {
	bw := bufio.NewWriter(w)
	_, _ = bw.WriteString("\ufeff") // so Excel reads the file as UTF-8
	cw := csv.NewWriter(bw)
	_ = cw.Write(fileListHeader)
	rows, err := database().Query("SELECT i.n, i.data, r.status, r.message FROM job_items i LEFT JOIN job_results r ON r.job_id = i.job_id AND r.n = i.n WHERE i.job_id = ? ORDER BY i.n", jobID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var n int
		var data string
		var status, message sql.NullString
		if rows.Scan(&n, &data, &status, &message) != nil {
			continue
		}
		it, err := itemFrom(n, data)
		if err != nil {
			continue
		}
		dl := it.Dl
		if dl == nil {
			dl = &DownloadInfo{}
		}
		parentID, size, added := "", "", ""
		if dl.ParentID != 0 {
			parentID = strconv.Itoa(dl.ParentID)
		}
		if it.Size != nil {
			size = strconv.FormatInt(*it.Size, 10)
		}
		if t, err := time.Parse(time.RFC3339, dl.Added); err == nil {
			added = t.Format("2006-01-02 15:04")
		}
		_ = cw.Write([]string{strconv.Itoa(it.RecordID), it.RecordLabel, dl.Form, parentID, dl.ParentLabel, labels[it.FieldID], it.Name, it.Path, size, added, downloadResult(status.String, message.String)})
	}
	cw.Flush()
	if err := cw.Error(); err != nil {
		return err
	}
	return bw.Flush()
}

func downloadResult(status, message string) string {
	switch status {
	case "verified", "already":
		return "Downloaded"
	case "":
		return "Not downloaded yet"
	case "skipped":
		return "Not downloaded: " + message
	}
	return "Failed: " + message
}

// openFolder shows a folder on this computer in Finder or File Explorer.
func openFolder(dir string) error {
	if _, err := os.Stat(dir); err != nil {
		return fileErr("The folder isn't there. It may have been moved or deleted.")
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("explorer.exe", dir)
	case "darwin":
		cmd = exec.Command("open", dir)
	default:
		cmd = exec.Command("xdg-open", dir)
	}
	return cmd.Start()
}
