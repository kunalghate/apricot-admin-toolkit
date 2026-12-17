package main

// Uploads ("runs") are executed by the local server, not the browser page.
//   - Every finished item is saved in the database straight away (db.go), so an upload survives
//     a closed page, a crash, or a restart, and never does the same item twice.
//   - Items and results stay in the database, not in memory: the loop fetches work in batches and
//     keeps counts as it goes, so an upload of a million rows uses as little memory as one of ten.
//   - Before each file upload the record is read again. If it already has this exact file, the item
//     counts as done, which makes re-running a whole batch safe.
//   - Problems that affect everything (Apricot down, credentials revoked, file server gone)
//     pause the upload instead of failing thousands of items, and it tries again by itself.
//   - Never two uploads to the same record at once. Verified live (2026-11-26): two simultaneous
//     uploads into different fields of one record both return 200, but one of the files is lost.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	jobConcurrency = 4
	systemicLimit  = 4 // problems in a row that look like "everything is broken" before pausing
	// Rows in a row refused for the same reason before a record upload stops (the mapping is probably wrong).
	repeatedFailureLimit = 5
	batchSize            = 200
)

// After such a pause, try again by itself: 1, 2, 5, 10, then every 15 minutes, for up to 3 hours.
var autoResumeMinutes = []int{1, 2, 5, 10, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15}

type jobMeta struct {
	ID             string  `json:"id"`
	CreatedAt      string  `json:"createdAt"`
	StartedAt      *string `json:"startedAt"`
	FinishedAt     *string `json:"finishedAt"`
	State          string  `json:"state"`
	PausedReason   *string `json:"pausedReason"`
	PauseMessage   string  `json:"pauseMessage,omitempty"`
	AutoResumeAt   *string `json:"autoResumeAt,omitempty"`
	ConnectionName string  `json:"connectionName"`
	OrgID          string  `json:"orgId,omitempty"`
}

type job struct {
	mu           sync.Mutex
	meta         jobMeta
	spec         JobSpec // without Items: those are in job_items
	total        int
	counts       map[string]int
	inProgress   map[int]bool
	completions  []time.Time
	rejectedExts map[string]bool
	generation   int
	runnerDone   chan struct{}
	errorPauses  int
	autoTimer    *time.Timer
	failStreak   int
	lastFail     string
}

var allStatuses = []string{"verified", "already", "skipped", "not_verified", "failed", "created", "files_missing", "check", "updated", "unchanged"}

func newJobState(meta jobMeta, spec JobSpec, total int) *job {
	spec.Items = nil
	return &job{meta: meta, spec: spec, total: total, counts: map[string]int{}, inProgress: map[int]bool{}, rejectedExts: map[string]bool{}}
}

// saveMeta saves the upload's state. Call with j.mu held.
func (j *job) saveMeta() {
	b, _ := json.Marshal(j.meta)
	if _, err := database().Exec("UPDATE jobs SET meta = ? WHERE id = ?", string(b), j.meta.ID); err != nil {
		fmt.Println("  The toolkit couldn't save an upload's state:", err)
	}
}

// record saves one result straight away. Call with j.mu held.
func (j *job) record(r ItemResult) {
	if err := saveResult(database(), j.meta.ID, r); err != nil {
		fmt.Println("  The toolkit couldn't save a result:", err)
	}
	j.counts[r.Status]++
	j.completions = append(j.completions, time.Now())
	if len(j.completions) > 60 {
		j.completions = j.completions[1:]
	}
}

// recount reads the counts from the database. Call with j.mu held.
func (j *job) recount() {
	j.counts = map[string]int{}
	rows, err := database().Query("SELECT status, COUNT(*) FROM job_results WHERE job_id = ? GROUP BY status", j.meta.ID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var s string
		var n int
		if rows.Scan(&s, &n) == nil {
			j.counts[s] = n
		}
	}
}

func (j *job) finished() int {
	n := 0
	for _, c := range j.counts {
		n += c
	}
	return n
}

func (j *job) summary() JobSummary {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.summaryLocked()
}

func (j *job) summaryLocked() JobSummary {
	counts := map[string]int{}
	for _, s := range allStatuses {
		counts[s] = j.counts[s]
	}
	remaining := j.total - j.finished()
	var perMinute *float64
	var eta *int
	if c := j.completions; j.meta.State == "running" && len(c) >= 3 {
		minutes := time.Since(c[0]).Minutes()
		if minutes > 0 {
			pm := float64(len(c)-1) / minutes
			perMinute = &pm
			if pm > 0 {
				eta = ptr(int(float64(remaining)/pm*60 + 0.5))
			}
		}
	}
	var autoResume *string
	if j.meta.State == "paused" {
		autoResume = j.meta.AutoResumeAt
	}
	return JobSummary{
		ID: j.meta.ID, CreatedAt: j.meta.CreatedAt, StartedAt: j.meta.StartedAt, FinishedAt: j.meta.FinishedAt,
		State: j.meta.State, PausedReason: j.meta.PausedReason, PauseMessage: j.meta.PauseMessage, AutoResumeAt: autoResume,
		ConnectionID: j.spec.ConnectionID, ConnectionName: j.meta.ConnectionName, OrgID: j.orgID(),
		FormID: j.spec.FormID, FormName: j.spec.FormName, LocationLabel: j.spec.LocationLabel, ReplaceExisting: j.spec.ReplaceExisting,
		Total: j.total, Counts: counts, InProgress: len(j.inProgress), PerMinute: perMinute, EtaSeconds: eta, Kind: j.spec.Kind,
		Mode: j.mode(), Download: j.spec.Download,
	}
}

// statusFilter is the SQL condition on r.status for a page filter.
func (j *job) statusFilter(filter string) string {
	load := j.spec.Kind == "load"
	switch filter {
	case "problems":
		return "r.status IN ('failed', 'not_verified', 'files_missing', 'check')"
	case "skipped":
		if load {
			return "r.status IN ('skipped', 'already')"
		}
		return "r.status = 'skipped'"
	case "done":
		if load {
			return "r.status IN ('verified', 'created', 'updated', 'unchanged')"
		}
		return "r.status IN ('verified', 'already')"
	case "pending":
		return "r.status IS NULL"
	case "recent":
		return "r.status IS NOT NULL"
	}
	return "1 = 1"
}

func (j *job) items(filter string, offset, limit int) (int, []JobItemView) {
	return j.itemsQuery(itemQuery{filter: filter, offset: offset, limit: limit})
}

// itemQuery is a page of a job's items, as the page's table asks for it.
type itemQuery struct {
	filter        string
	sort, dir, q  string
	offset, limit int
}

func (j *job) itemsQuery(iq itemQuery) (int, []JobItemView) {
	filter, offset, limit := iq.filter, iq.offset, iq.limit
	j.mu.Lock()
	where := j.statusFilter(filter)
	args := []any{j.meta.ID}
	// Search: the row number, the record ID, Apricot's message, and (attach jobs) the file and record.
	if q := strings.TrimSpace(iq.q); q != "" {
		where += " AND (r.message LIKE ? OR CAST(r.record_id AS TEXT) = ? OR CAST(i.n + 2 AS TEXT) = ? OR i.data LIKE ?)"
		like := "%" + strings.NewReplacer("%", "", "_", "").Replace(q) + "%"
		args = append(args, like, q, q, like)
	}
	labels := map[int]string{}
	for _, f := range j.spec.Fields {
		labels[f.ID] = f.Label
	}
	load := j.spec.Kind == "load"
	j.mu.Unlock()
	db := database()
	from := "FROM job_items i LEFT JOIN job_results r ON r.job_id = i.job_id AND r.n = i.n WHERE i.job_id = ? AND " + where
	total := 0
	_ = db.QueryRow("SELECT COUNT(*) "+from, args...).Scan(&total)
	order := "i.n"
	if filter == "recent" {
		order = "r.at DESC"
	}
	dir := "ASC"
	if iq.dir == "desc" {
		dir = "DESC"
	}
	switch iq.sort {
	case "row":
		order = "i.n " + dir
	case "status":
		order = "r.status " + dir + ", i.n"
	case "record":
		order = "r.record_id " + dir + ", i.n"
	case "time":
		order = "r.at " + dir + ", i.n"
	case "file":
		order = "json_extract(i.data, '$.name') " + dir + ", i.n"
	}
	views := []JobItemView{}
	const cols = "SELECT i.n, i.data, r.status, r.message, r.code, r.file, r.record_id, r.at "
	if iq.sort == "activity" {
		// The job page's own order: finished items newest first, so new results show at the top while it
		// runs, then the others in order. Two queries, so neither sorts the whole job: the first walks the
		// job_results_at index backwards, the second the items in order.
		doneFrom := "FROM job_results r JOIN job_items i ON i.job_id = r.job_id AND i.n = r.n WHERE r.job_id = ? AND " + where
		finished := 0
		_ = db.QueryRow("SELECT COUNT(*) "+doneFrom, args...).Scan(&finished)
		if offset < finished {
			if rows, err := db.Query(cols+doneFrom+" ORDER BY r.at DESC, r.n DESC LIMIT ? OFFSET ?", append(args, limit, offset)...); err == nil {
				views = append(views, j.scanItems(rows, labels, load)...)
			}
		}
		if rest := limit - len(views); rest > 0 {
			from := offset - finished
			if from < 0 {
				from = 0
			}
			if rows, err := db.Query(cols+"FROM job_items i LEFT JOIN job_results r ON r.job_id = i.job_id AND r.n = i.n WHERE i.job_id = ? AND r.n IS NULL AND "+where+" ORDER BY i.n LIMIT ? OFFSET ?", append(args, rest, from)...); err == nil {
				views = append(views, j.scanItems(rows, labels, load)...)
			}
		}
		return total, views
	}
	rows, err := db.Query(cols+from+" ORDER BY "+order+" LIMIT ? OFFSET ?", append(args, limit, offset)...)
	if err != nil {
		return total, views
	}
	return total, append(views, j.scanItems(rows, labels, load)...)
}

// scanItems reads item rows (the columns of itemsQuery) and closes them.
func (j *job) scanItems(rows *sql.Rows, labels map[int]string, load bool) []JobItemView {
	views := []JobItemView{}
	defer rows.Close()
	for rows.Next() {
		var n int
		var data string
		var status, message, code, file, at sql.NullString
		var recordID sql.NullInt64
		if rows.Scan(&n, &data, &status, &message, &code, &file, &recordID, &at) != nil {
			continue
		}
		it, _ := itemFrom(n, data)
		v := JobItemView{JobItem: it}
		if !load {
			v.FieldLabel = labels[it.FieldID]
			if v.FieldLabel == "" {
				v.FieldLabel = fmt.Sprintf("Field %d", it.FieldID)
			}
		}
		if status.Valid {
			r := scanResult(status.String, message.String, code.String, file, int(recordID.Int64), at.String, it.N)
			v.Result = &r
		}
		views = append(views, v)
	}
	return views
}

// start starts or continues the upload. limit > 0 means do only that many more, then pause (the test).
func (j *job) start(limit int) {
	j.mu.Lock()
	if j.meta.State == "done" {
		j.mu.Unlock()
		return
	}
	if j.runnerDone != nil {
		// A pause is still finishing its last few items: wait, then go again.
		j.generation++
		done := j.runnerDone
		j.mu.Unlock()
		<-done
		j.mu.Lock()
	}
	if j.autoTimer != nil {
		j.autoTimer.Stop()
		j.autoTimer = nil
	}
	j.meta.State = "running"
	j.meta.PausedReason = nil
	j.meta.PauseMessage = ""
	j.meta.AutoResumeAt = nil
	j.failStreak, j.lastFail = 0, ""
	if j.meta.StartedAt == nil {
		j.meta.StartedAt = ptr(nowISO())
	}
	j.saveMeta()
	done := make(chan struct{})
	j.runnerDone = done
	gen := j.generation
	j.mu.Unlock()
	go func() {
		j.loop(gen, limit)
		j.mu.Lock()
		if j.runnerDone == done {
			j.runnerDone = nil
		}
		j.mu.Unlock()
		close(done)
	}()
}

func (j *job) pause(reason, message string) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.pauseLocked(reason, message)
}

func (j *job) pauseLocked(reason, message string) {
	if j.meta.State != "running" {
		return
	}
	j.generation++
	j.meta.State = "paused"
	j.meta.PausedReason = ptr(reason)
	j.meta.PauseMessage = message
	j.meta.AutoResumeAt = nil
	if reason == "error" {
		// Outages are usually short. Try again by itself, so an overnight upload does not wait for morning.
		if j.errorPauses < len(autoResumeMinutes) {
			minutes := autoResumeMinutes[j.errorPauses]
			j.errorPauses++
			at := time.Now().Add(time.Duration(minutes) * time.Minute)
			j.meta.AutoResumeAt = ptr(at.UTC().Format("2006-01-02T15:04:05.000Z"))
			j.autoTimer = time.AfterFunc(time.Duration(minutes)*time.Minute, func() {
				j.mu.Lock()
				again := j.meta.State == "paused" && j.meta.PausedReason != nil && *j.meta.PausedReason == "error"
				j.mu.Unlock()
				if again {
					j.start(0)
				}
			})
		}
	} else {
		j.errorPauses = 0
	}
	j.saveMeta()
}

// retryProblems puts the problem items back in the queue and starts again.
func (j *job) retryProblems() {
	j.mu.Lock()
	_, err := database().Exec(`DELETE FROM job_results WHERE job_id = ? AND (status IN ('failed', 'not_verified', 'files_missing', 'check')
		OR (status = 'skipped' AND (code = 'rejected_type' OR message LIKE 'Apricot rejected%')))`, j.meta.ID)
	if err != nil {
		fmt.Println("  The toolkit couldn't reset the problem items:", err)
	}
	j.recount()
	j.rejectedExts = map[string]bool{}
	j.meta.State = "paused"
	j.meta.FinishedAt = nil
	j.mu.Unlock()
	j.start(0)
}

// systemicError is a failure that is not about this one item: try it again later, and count it towards pausing.
type systemicError struct{ msg string }

func (e *systemicError) Error() string { return e.msg }

func classify(err error) (systemic bool, message string, rejectedType bool) {
	var se *systemicError
	var ae *ApricotError
	var fe *FileError
	switch {
	case errors.As(err, &se):
		return true, se.msg, false
	case errors.As(err, &ae):
		return ae.Status == 0 || ae.Status == 401 || ae.Status == 429 || ae.Status >= 500, ae.Msg, reFileTypeWord.MatchString(ae.Detail)
	case errors.As(err, &fe):
		return fe.Code == "unreachable" || fe.Code == "missing_secret", fe.Msg, false
	}
	return true, err.Error(), false
}

// queued is one item waiting to be done, with its row values for record uploads.
type queued struct {
	item JobItem
	row  *loadRow
	// notBefore: an item put back after an outage waits a little before it's tried again.
	notBefore time.Time
}

// itemFrom reads job_items.data. A record upload's items are just row numbers, so they're saved
// as "" to keep the database small (a million rows), and rebuilt here.
func itemFrom(n int, data string) (JobItem, error) {
	if data == "" {
		return JobItem{N: n, SheetRow: ptr(sheetRowNumber(n))}, nil
	}
	var it JobItem
	err := json.Unmarshal([]byte(data), &it)
	return it, err
}

// pendingAfter fetches up to batchSize items without a result, after item n.
func (j *job) pendingAfter(after int) ([]queued, error) {
	rows, err := database().Query(`SELECT i.n, i.data FROM job_items i LEFT JOIN job_results r ON r.job_id = i.job_id AND r.n = i.n
		WHERE i.job_id = ? AND i.n > ? AND r.n IS NULL ORDER BY i.n LIMIT ?`, j.meta.ID, after, batchSize)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []queued
	for rows.Next() {
		var n int
		var data string
		if err := rows.Scan(&n, &data); err != nil {
			return nil, err
		}
		var q queued
		if q.item, err = itemFrom(n, data); err != nil {
			return nil, err
		}
		out = append(out, q)
	}
	return out, rows.Err()
}

// rowSource reads a record upload's rows from the spreadsheet copy, in order, converted the way the
// check converted them.
type rowSource struct {
	sheet *sheetReader
	conv  *converter
	keys  []MatchKey
	field []FieldInfo
}

func (j *job) openRows() (*rowSource, error) {
	l := j.spec.Load
	sr, err := openSheet(l.SheetID)
	if err != nil {
		return nil, err
	}
	day, err := time.Parse("2006-01-02", l.Today)
	if err != nil {
		day = time.Now()
	}
	return &rowSource{sheet: sr, conv: newConverter(l.Fields, l.Mapping, day), keys: l.KeyFields, field: l.Fields}, nil
}

// get returns row n. Rows must be asked for in increasing order.
func (rs *rowSource) get(n int) *loadRow {
	cells, err := rs.sheet.row(n)
	if err != nil {
		return nil
	}
	return makeLoadRow(rs.conv, rs.keys, rs.field, cells)
}

func (j *job) loop(gen, limit int) {
	var buffer, retry []queued
	cursor, exhausted := -1, false
	var rows *rowSource
	if j.spec.Kind == "load" {
		var err error
		if rows, err = j.openRows(); err != nil {
			_, msg, _ := classify(err)
			j.mu.Lock()
			j.pauseLocked("user", msg)
			j.mu.Unlock()
			return
		}
		defer rows.sheet.Close()
	}
	started, systemicInRow := 0, 0
	attempts := map[int]int{}
	busyRecords := map[int]bool{}
	// pick returns the next item, or wait=true when everything waiting is for a record another
	// worker is busy with. Call with j.mu held.
	pick := func() (q queued, ok, wait bool, err error) {
		if len(buffer) < batchSize/4 && !exhausted {
			more, err := j.pendingAfter(cursor)
			if err != nil {
				return queued{}, false, false, err
			}
			if len(more) < batchSize {
				exhausted = true
			}
			for _, m := range more {
				cursor = m.item.N
				if rows != nil {
					m.row = rows.get(m.item.N)
				}
				if !j.inProgress[m.item.N] {
					buffer = append(buffer, m)
				}
			}
		}
		// Items put back after an outage come back after a short wait, not only at the very end:
		// a record upload's row that may have been created should be settled soon.
		now := time.Now()
		kept := retry[:0]
		for _, r := range retry {
			if !r.notBefore.After(now) || (len(buffer) == 0 && exhausted) {
				buffer = append([]queued{r}, buffer...)
			} else {
				kept = append(kept, r)
			}
		}
		retry = kept
		if len(buffer) == 0 && len(retry) > 0 {
			return queued{}, false, true, nil
		}
		if len(buffer) == 0 {
			return queued{}, false, false, nil
		}
		for i, b := range buffer {
			if b.item.RecordID != 0 && busyRecords[b.item.RecordID] {
				continue
			}
			buffer = append(buffer[:i:i], buffer[i+1:]...)
			return b, true, false, nil
		}
		return queued{}, false, true, nil
	}

	holdAwake()
	var wg sync.WaitGroup
	for w := 0; w < jobConcurrency; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				j.mu.Lock()
				if j.generation != gen || j.meta.State != "running" || (limit > 0 && started >= limit) {
					j.mu.Unlock()
					return
				}
				q, ok, wait, err := pick()
				if err != nil {
					j.pauseLocked("error", "The toolkit can't read this upload from its database.")
					j.mu.Unlock()
					return
				}
				if wait {
					j.mu.Unlock()
					time.Sleep(150 * time.Millisecond)
					continue
				}
				if !ok {
					j.mu.Unlock()
					return
				}
				item := q.item
				started++
				j.inProgress[item.N] = true
				if item.RecordID != 0 {
					busyRecords[item.RecordID] = true
				}
				j.mu.Unlock()

				r, err := j.process(item, q.row)

				j.mu.Lock()
				delete(j.inProgress, item.N)
				delete(busyRecords, item.RecordID)
				if err == nil {
					j.record(r)
					systemicInRow = 0
					j.errorPauses = 0
					if j.spec.Kind == "load" {
						if r.Status == "failed" && r.Message == j.lastFail {
							j.failStreak++
						} else if r.Status == "failed" {
							j.lastFail, j.failStreak = r.Message, 1
						} else {
							j.lastFail, j.failStreak = "", 0
						}
						if j.failStreak >= repeatedFailureLimit {
							j.failStreak = 0
							j.pauseLocked("repeated", r.Message)
						}
					}
					j.mu.Unlock()
					continue
				}
				systemic, msg, _ := classify(err)
				attempts[item.N]++
				if !systemic || attempts[item.N] >= 3 {
					// About this item only, or it keeps failing on its own: record it and move on.
					// A record upload's row stays safe: its create log says whether it was sent.
					j.record(ItemResult{N: item.N, Status: "failed", Message: msg, At: nowISO()})
					if !systemic {
						systemicInRow = 0
					}
					j.mu.Unlock()
					continue
				}
				// Leave it unrecorded so it is tried again on resume, and give it another go in half a minute.
				q.notBefore = time.Now().Add(30 * time.Second)
				retry = append(retry, q)
				started--
				systemicInRow++
				if systemicInRow >= systemicLimit {
					j.pauseLocked("error", msg)
					j.mu.Unlock()
					continue
				}
				delay := time.Duration(3*systemicInRow) * time.Second
				j.mu.Unlock()
				time.Sleep(delay)
			}
		}()
	}
	wg.Wait()
	releaseAwake()
	if j.spec.Kind == "download" {
		j.writeFileList()
	}

	j.mu.Lock()
	defer j.mu.Unlock()
	if j.meta.State != "running" || j.generation != gen {
		return
	}
	switch {
	case j.finished() >= j.total:
		j.meta.State = "done"
		j.meta.FinishedAt = ptr(nowISO())
		j.saveMeta()
		// Dropped-file copies are deleted once every file is safely attached.
		if j.counts["failed"]+j.counts["not_verified"]+j.counts["files_missing"]+j.counts["check"] == 0 {
			for _, id := range stagesOf(j.spec) {
				removeStage(id)
			}
		}
	case limit > 0:
		j.pauseLocked("trial", "")
	default:
		// Items were pushed back and the queue ran dry while they waited.
		j.meta.State = "paused"
		j.meta.PausedReason = ptr("error")
		if j.meta.PauseMessage == "" {
			j.meta.PauseMessage = "Some items couldn't be processed yet. Continue to try them again."
		}
		j.saveMeta()
	}
}

func (j *job) location(item JobItem) FileLocation {
	if item.Loc != nil && *item.Loc >= 0 && *item.Loc < len(j.spec.Locations) {
		return j.spec.Locations[*item.Loc]
	}
	if len(j.spec.Locations) > 0 && item.Loc == nil {
		return j.spec.Locations[0]
	}
	return j.spec.Location
}

func sameFile(existing *AttachedFile, name string, size *int64) bool {
	if simplify(existing.Filename) != simplify(name) {
		return false
	}
	return existing.Size == nil || size == nil || *existing.Size == *size
}

// process handles one file. A returned error means "not decided": the loop classifies it.
func (j *job) process(item JobItem, row *loadRow) (ItemResult, error) {
	if j.spec.Kind == "download" {
		return j.processDownload(item)
	}
	if j.spec.Kind == "load" {
		if j.spec.Load.Mapping.updating() {
			return j.processUpdate(item, row)
		}
		return j.processLoad(item, row)
	}
	done := func(status, message string, file *AttachedFile, code string) (ItemResult, error) {
		return ItemResult{N: item.N, Status: status, Message: message, Code: code, File: file, At: nowISO()}, nil
	}
	var field *JobField
	for i := range j.spec.Fields {
		if j.spec.Fields[i].ID == item.FieldID {
			field = &j.spec.Fields[i]
		}
	}
	ext := fileExtension(item.Name)
	j.mu.Lock()
	rejected := ext != "" && j.rejectedExts[ext]
	j.mu.Unlock()
	if rejected {
		return done("skipped", fmt.Sprintf("Skipped: Apricot rejected .%s files earlier in this upload.", ext), nil, "rejected_type")
	}
	if isBlockedFile(item.Name) {
		return done("failed", "Program files like .exe can't be attached.", nil, "")
	}
	if field != nil && field.ImageOnly && !isImageFile(item.Name) {
		return done("failed", "This is an image field, so only images can go in it.", nil, "")
	}
	if item.Size != nil && *item.Size > maxUploadBytes {
		return done("failed", "This file is larger than the 10 MB limit.", nil, "")
	}
	c, err := clientFor(j.spec.ConnectionID)
	if err != nil {
		return ItemResult{}, err
	}

	// 1. Look at the record as it is right now.
	rec, err := c.getRecord(item.RecordID)
	if err != nil {
		return ItemResult{}, err
	}
	if rec == nil {
		return done("failed", "The record no longer exists, or this Apricot user can't see it.", nil, "")
	}
	if toInt(rec.Attributes["form_id"]) != j.spec.FormID {
		return done("failed", "This record is on a different form.", nil, "")
	}
	existing := attachedFile(rec.Attributes, item.FieldID)
	if existing != nil && sameFile(existing, item.Name, item.Size) {
		return done("already", "The record already has this exact file (same name and size), so it wasn't uploaded again.", existing, "")
	}
	if existing != nil && !j.spec.ReplaceExisting {
		return done("skipped", fmt.Sprintf("Skipped: the record already has %q.", existing.Filename), existing, "")
	}

	// 2 to 4. Get the file, upload it, and read the record back to prove it's there.
	status, message, file, err := j.sendFile(c, item.RecordID, item.FieldID, j.location(item), item.Path, item.Name)
	if err != nil {
		return ItemResult{}, err
	}
	return done(status, message, file, "")
}

// sendFile reads one file from its location, uploads it into a field, and reads the record back to
// prove it's there. A returned error is systemic (the location or Apricot is down): try again later.
func (j *job) sendFile(c *ApricotClient, recordID, fieldID int, loc FileLocation, path, name string) (status, message string, file *AttachedFile, err error) {
	ext := fileExtension(name)
	data, fetchedName, err := readLocationFile(loc, path)
	if err != nil {
		if systemic, msg, _ := classify(err); systemic {
			return "", "", nil, &systemicError{msg}
		}
		var fe *FileError
		if errors.As(err, &fe) {
			return "failed", fe.Msg, nil, nil
		}
		return "failed", err.Error(), nil, nil
	}
	// Web links often end in an ID: prefer the server's file name when ours has no extension.
	if fileExtension(name) == "" && fileExtension(fetchedName) != "" {
		name = fetchedName
	}
	if len(data) > maxUploadBytes {
		return "failed", "This file is larger than the 10 MB limit.", nil, nil
	}
	if len(data) == 0 {
		return "failed", "This file is empty (0 bytes).", nil, nil
	}

	if err := c.uploadAttachment(recordID, fieldID, data, name); err != nil {
		systemic, msg, rejectedType := classify(err)
		if systemic {
			return "", "", nil, &systemicError{msg}
		}
		if rejectedType && ext != "" {
			j.mu.Lock()
			j.rejectedExts[ext] = true
			j.mu.Unlock()
		}
		return "failed", msg, nil, nil
	}

	after, err := c.getRecord(recordID)
	if err != nil {
		return "", "", nil, err
	}
	var afterFile *AttachedFile
	if after != nil {
		afterFile = attachedFile(after.Attributes, fieldID)
	}
	if afterFile == nil {
		return "not_verified", "Apricot accepted the upload, but the file isn't on the record.", nil, nil
	}
	if simplify(afterFile.Filename) == simplify(name) || (afterFile.Size != nil && *afterFile.Size == int64(len(data))) {
		return "verified", "", afterFile, nil
	}
	return "not_verified", fmt.Sprintf("Apricot accepted the upload, but the record shows %q.", afterFile.Filename), afterFile, nil
}

// stagesOf lists the folders of dragged-in files an upload reads from.
func stagesOf(spec JobSpec) []string {
	var out []string
	for _, l := range append([]FileLocation{spec.Location}, spec.Locations...) {
		if l.Kind == "dropped" {
			out = append(out, l.StageID)
		}
	}
	return out
}

// ── Registry ──

var (
	jobsMu sync.Mutex
	jobs   = map[string]*job{}
)

// loadJobs loads saved uploads at startup. Anything that was running is "interrupted".
func loadJobs() {
	rows, err := database().Query("SELECT id, meta, spec, total FROM jobs")
	if err != nil {
		fmt.Println("  Saved uploads can't be read:", err)
		return
	}
	var loaded []*job
	for rows.Next() {
		var id, meta, spec string
		var total int
		if rows.Scan(&id, &meta, &spec, &total) != nil {
			continue
		}
		var m jobMeta
		var s JobSpec
		if json.Unmarshal([]byte(meta), &m) != nil || json.Unmarshal([]byte(spec), &s) != nil {
			fmt.Printf("  The saved upload %s can't be read.\n", id)
			continue
		}
		m.ID = id
		if s.Kind == "load" && s.Load == nil {
			s.Load = &LoadSpec{}
		}
		loaded = append(loaded, newJobState(m, s, total))
	}
	rows.Close()
	keep := map[string]bool{}
	for _, j := range loaded {
		j.mu.Lock()
		j.recount()
		if j.meta.State == "running" || (j.meta.State == "paused" && j.meta.PausedReason != nil && *j.meta.PausedReason == "error") {
			j.meta.State = "interrupted"
			j.meta.AutoResumeAt = nil
			j.saveMeta()
		}
		if j.meta.State != "done" {
			for _, id := range stagesOf(j.spec) {
				keep[id] = true
			}
		}
		j.mu.Unlock()
		jobs[j.meta.ID] = j
	}
	cleanStaging(keep)
}

// insertJob saves a new upload with its items, in one transaction.
func insertJob(meta jobMeta, spec JobSpec, items []JobItem) (*job, error) {
	return insertJobItems(meta, spec, len(items), func(add func(JobItem) error) error {
		for _, it := range items {
			if err := add(it); err != nil {
				return err
			}
		}
		return nil
	})
}

// insertJobItems saves a new upload whose items are produced one at a time by each, so a million
// rows never sit in memory together.
func insertJobItems(meta jobMeta, spec JobSpec, total int, each func(add func(JobItem) error) error) (*job, error) {
	tx, err := database().Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	specOnly := spec
	specOnly.Items = nil
	m, _ := json.Marshal(meta)
	s, _ := json.Marshal(specOnly)
	if _, err := tx.Exec("INSERT INTO jobs (id, kind, created_at, meta, spec, total) VALUES (?, ?, ?, ?, ?, ?)", meta.ID, spec.Kind, meta.CreatedAt, string(m), string(s), total); err != nil {
		return nil, err
	}
	ins, err := tx.Prepare("INSERT INTO job_items (job_id, n, data) VALUES (?, ?, ?)")
	if err != nil {
		return nil, err
	}
	defer ins.Close()
	count := 0
	err = each(func(it JobItem) error {
		data := ""
		if spec.Kind != "load" {
			d, _ := json.Marshal(it)
			data = string(d)
		}
		count++
		_, err := ins.Exec(meta.ID, it.N, data)
		return err
	})
	if err != nil {
		return nil, err
	}
	if count != total {
		return nil, fmt.Errorf("expected %d items, got %d", total, count)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	j := newJobState(meta, spec, total)
	jobsMu.Lock()
	jobs[meta.ID] = j
	jobsMu.Unlock()
	return j, nil
}

func newJobID() string { return time.Now().UTC().Format("2006-01-02") + "-" + newID()[:8] }

func createJob(spec JobSpec) (JobSummary, error) {
	conn := getConnection(spec.ConnectionID)
	if conn == nil {
		return JobSummary{}, fileErr("This connection no longer exists.")
	}
	if len(spec.Items) == 0 {
		return JobSummary{}, fileErr("There are no files to upload.")
	}
	for n := range spec.Items {
		spec.Items[n].N = n
	}
	meta := jobMeta{ID: newJobID(), CreatedAt: nowISO(), State: "ready", ConnectionName: conn.Name, OrgID: deref(conn.OrgID)}
	j, err := insertJob(meta, spec, spec.Items)
	if err != nil {
		return JobSummary{}, err
	}
	return j.summary(), nil
}

func getJob(id string) *job {
	jobsMu.Lock()
	defer jobsMu.Unlock()
	return jobs[id]
}

func listJobs() []JobSummary {
	jobsMu.Lock()
	list := make([]*job, 0, len(jobs))
	for _, j := range jobs {
		list = append(list, j)
	}
	jobsMu.Unlock()
	out := []JobSummary{}
	for _, j := range list {
		out = append(out, j.summary())
	}
	sort.Slice(out, func(a, b int) bool { return out[a].CreatedAt > out[b].CreatedAt })
	return out
}

func deleteJob(id string) error {
	j := getJob(id)
	if j == nil {
		return nil
	}
	j.mu.Lock()
	running := j.meta.State == "running"
	j.mu.Unlock()
	if running {
		return fileErr("Stop the upload before you remove it.")
	}
	if _, err := database().Exec("DELETE FROM jobs WHERE id = ?", id); err != nil {
		return err
	}
	defer compactDatabase()
	jobsMu.Lock()
	delete(jobs, id)
	jobsMu.Unlock()
	for _, s := range stagesOf(j.spec) {
		removeStage(s)
	}
	if j.spec.Kind == "load" && j.spec.Load != nil {
		removeSheetIfUnused(j.spec.Load.SheetID)
		_ = os.Remove(j.restorePath())
		removeFileIndex(id)
	}
	return nil
}

// setup is what this job was set up with, for starting another job from it.
func (j *job) setup() JobSetup {
	j.mu.Lock()
	spec := j.spec
	j.mu.Unlock()
	s := JobSetup{Kind: "attach", ConnectionID: spec.ConnectionID, FormID: spec.FormID, FormName: spec.FormName,
		ReplaceExisting: spec.ReplaceExisting, Locations: []SavedLocation{}, Attach: spec.Attach, FieldLabels: map[int]string{}}
	for _, f := range spec.Fields {
		s.FieldLabels[f.ID] = f.Label
	}
	locs := spec.Locations
	if len(locs) == 0 && spec.Location.Kind != "" {
		locs = []FileLocation{spec.Location}
	}
	labels := spec.LocationLabels
	if len(labels) != len(locs) {
		// Jobs from before 0.4 kept one label for all places, joined with " + ".
		labels = strings.Split(spec.LocationLabel, " + ")
	}
	for i, l := range locs {
		label := ""
		if i < len(labels) {
			label = labels[i]
		}
		s.Locations = append(s.Locations, SavedLocation{Location: l, Label: label})
	}
	if spec.Kind == "load" && spec.Load != nil {
		ld := spec.Load
		m := ld.Mapping
		s.Kind, s.Mode, s.Mapping, s.FileLocations, s.Programs = "load", j.mode(), &m, ld.FileLocations, ld.Programs
		s.SheetID, s.SheetName, s.Columns = ld.SheetID, ld.SheetName, ld.Columns
		for _, f := range ld.Fields {
			s.FieldLabels[f.ID] = f.Label
		}
		if sh, err := getSheet(ld.SheetID); err == nil {
			s.SheetAvailable = true
			if len(s.Columns) == 0 {
				s.Columns = sh.Columns
			}
		}
		if len(spec.Locations) == 0 {
			s.Locations = []SavedLocation{} // no file fields: the location was never used
		}
	}
	return s
}

// mode is "create" or "update" for record uploads, "" for attaching files.
func (j *job) mode() string {
	if j.spec.Kind != "load" || j.spec.Load == nil {
		return ""
	}
	if j.spec.Load.Mapping.updating() {
		return "update"
	}
	return "create"
}

// orgID: the organization the job works on. Jobs made before 0.8.0 didn't keep it: their connection's.
func (j *job) orgID() string {
	if j.meta.OrgID != "" {
		return j.meta.OrgID
	}
	if c := getConnection(j.spec.ConnectionID); c != nil {
		return deref(c.OrgID)
	}
	return ""
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
