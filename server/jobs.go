package main

// Uploads ("runs") are executed by the local server, not the browser page.
//   - Every finished file is written to disk immediately (results.jsonl), so an upload survives
//     a closed page, a crash, or a restart, and never uploads the same file twice.
//   - Before each upload the record is read again. If it already has this exact file, the item
//     counts as done, which makes re-running a whole batch safe.
//   - Problems that affect everything (Apricot down, credentials revoked, file server gone)
//     pause the upload instead of failing thousands of files, and it tries again by itself.
//   - Never two uploads to the same record at once. Verified live (2026-11-26): two simultaneous
//     uploads into different fields of one record both return 200, but one of the files is lost.

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	jobConcurrency = 4
	systemicLimit  = 4 // problems in a row that look like "everything is broken" before pausing
)

// After such a pause, try again by itself: 1, 2, 5, 10, then every 15 minutes, for up to 3 hours.
var autoResumeMinutes = []int{1, 2, 5, 10, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15}

func runsDir() string {
	d := filepath.Join(dataDir(), "runs")
	_ = os.MkdirAll(d, 0o755)
	return d
}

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
	Environment    string  `json:"environment"`
}

type job struct {
	mu           sync.Mutex
	meta         jobMeta
	spec         JobSpec
	results      map[int]ItemResult
	inProgress   map[int]bool
	completions  []time.Time
	rejectedExts map[string]bool
	generation   int
	runnerDone   chan struct{}
	errorPauses  int
	autoTimer    *time.Timer
}

func (j *job) dir() string { return filepath.Join(runsDir(), j.meta.ID) }

// saveMeta writes run.json. Call with j.mu held.
func (j *job) saveMeta() {
	_ = writeJSON(filepath.Join(j.dir(), "run.json"), map[string]any{"meta": j.meta, "spec": j.spec}, false)
}

// record saves one result straight away. Call with j.mu held.
func (j *job) record(r ItemResult) {
	j.results[r.N] = r
	if f, err := os.OpenFile(filepath.Join(j.dir(), "results.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		b, _ := json.Marshal(r)
		_, _ = f.Write(append(b, '\n'))
		_ = f.Close()
	}
	j.completions = append(j.completions, time.Now())
	if len(j.completions) > 60 {
		j.completions = j.completions[1:]
	}
}

func (j *job) rewriteResults() {
	var sb strings.Builder
	ns := make([]int, 0, len(j.results))
	for n := range j.results {
		ns = append(ns, n)
	}
	sort.Ints(ns)
	for _, n := range ns {
		b, _ := json.Marshal(j.results[n])
		sb.Write(b)
		sb.WriteByte('\n')
	}
	_ = os.WriteFile(filepath.Join(j.dir(), "results.jsonl"), []byte(sb.String()), 0o644)
}

func (j *job) summary() JobSummary {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.summaryLocked()
}

func (j *job) summaryLocked() JobSummary {
	counts := map[string]int{"verified": 0, "already": 0, "skipped": 0, "not_verified": 0, "failed": 0}
	for _, r := range j.results {
		counts[r.Status]++
	}
	remaining := len(j.spec.Items) - len(j.results)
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
		ConnectionID: j.spec.ConnectionID, ConnectionName: j.meta.ConnectionName, Environment: j.meta.Environment,
		FormName: j.spec.FormName, LocationLabel: j.spec.LocationLabel, ReplaceExisting: j.spec.ReplaceExisting,
		Total: len(j.spec.Items), Counts: counts, InProgress: len(j.inProgress), PerMinute: perMinute, EtaSeconds: eta,
	}
}

func (j *job) items(filter string, offset, limit int) (int, []JobItemView) {
	j.mu.Lock()
	defer j.mu.Unlock()
	labels := map[int]string{}
	for _, f := range j.spec.Fields {
		labels[f.ID] = f.Label
	}
	var list []JobItem
	for _, it := range j.spec.Items {
		r, has := j.results[it.N]
		keep := true
		switch filter {
		case "problems":
			keep = has && (r.Status == "failed" || r.Status == "not_verified")
		case "skipped":
			keep = has && r.Status == "skipped"
		case "done":
			keep = has && (r.Status == "verified" || r.Status == "already")
		case "pending":
			keep = !has
		case "recent":
			keep = has
		}
		if keep {
			list = append(list, it)
		}
	}
	if filter == "recent" {
		sort.SliceStable(list, func(a, b int) bool { return j.results[list[a].N].At > j.results[list[b].N].At })
	}
	total := len(list)
	if offset > total {
		offset = total
	}
	end := offset + limit
	if end > total {
		end = total
	}
	views := []JobItemView{}
	for _, it := range list[offset:end] {
		v := JobItemView{JobItem: it, FieldLabel: labels[it.FieldID]}
		if v.FieldLabel == "" {
			v.FieldLabel = fmt.Sprintf("Field %d", it.FieldID)
		}
		if r, ok := j.results[it.N]; ok {
			r := r
			v.Result = &r
		}
		views = append(views, v)
	}
	return total, views
}

// start starts or continues the upload. limit > 0 means do only that many more, then pause (the test).
func (j *job) start(limit int) {
	j.mu.Lock()
	if j.meta.State == "done" {
		j.mu.Unlock()
		return
	}
	if j.runnerDone != nil {
		// A pause is still finishing its last few files: wait, then go again.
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

// retryProblems puts the problem files back in the queue and starts again.
func (j *job) retryProblems() {
	j.mu.Lock()
	for n, r := range j.results {
		if r.Status == "failed" || r.Status == "not_verified" || (r.Status == "skipped" && (r.Code == "rejected_type" || strings.HasPrefix(r.Message, "Apricot rejected"))) {
			delete(j.results, n)
		}
	}
	j.rejectedExts = map[string]bool{}
	j.rewriteResults()
	j.meta.State = "paused"
	j.meta.FinishedAt = nil
	j.mu.Unlock()
	j.start(0)
}

// systemicError is a failure that is not about this one file: try it again later, and count it towards pausing.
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

func (j *job) loop(gen, limit int) {
	j.mu.Lock()
	var queue []JobItem
	for _, it := range j.spec.Items {
		if _, done := j.results[it.N]; !done && !j.inProgress[it.N] {
			queue = append(queue, it)
		}
	}
	j.mu.Unlock()

	next, started, systemicInRow := 0, 0, 0
	attempts := map[int]int{}
	taken := map[int]bool{}
	busyRecords := map[int]bool{}
	// pick returns the next item, or wait=true when everything left is for a record another upload is busy with.
	// Call with j.mu held.
	pick := func() (item JobItem, ok bool, wait bool) {
		for next < len(queue) && taken[next] {
			next++
		}
		if next >= len(queue) {
			return JobItem{}, false, false
		}
		for i := next; i < len(queue); i++ {
			if taken[i] || busyRecords[queue[i].RecordID] {
				continue
			}
			taken[i] = true
			return queue[i], true, false
		}
		return JobItem{}, false, true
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
				item, ok, wait := pick()
				if wait {
					j.mu.Unlock()
					time.Sleep(150 * time.Millisecond)
					continue
				}
				if !ok {
					j.mu.Unlock()
					return
				}
				started++
				j.inProgress[item.N] = true
				busyRecords[item.RecordID] = true
				j.mu.Unlock()

				r, err := j.process(item)

				j.mu.Lock()
				delete(j.inProgress, item.N)
				delete(busyRecords, item.RecordID)
				if err == nil {
					j.record(r)
					systemicInRow = 0
					j.errorPauses = 0
					j.mu.Unlock()
					continue
				}
				systemic, msg, _ := classify(err)
				attempts[item.N]++
				if !systemic || attempts[item.N] >= 3 {
					// About this file only, or it keeps failing on its own: record it and move on.
					j.record(ItemResult{N: item.N, Status: "failed", Message: msg, At: nowISO()})
					if !systemic {
						systemicInRow = 0
					}
					j.mu.Unlock()
					continue
				}
				// Leave it unrecorded so it is tried again on resume, and give it another go later in this upload.
				queue = append(queue, item)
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

	j.mu.Lock()
	defer j.mu.Unlock()
	if j.meta.State != "running" || j.generation != gen {
		return
	}
	switch {
	case len(j.results) >= len(j.spec.Items):
		j.meta.State = "done"
		j.meta.FinishedAt = ptr(nowISO())
		j.saveMeta()
		// Dropped-file copies are deleted once every file is safely attached.
		s := j.summaryLocked()
		if s.Counts["failed"]+s.Counts["not_verified"] == 0 {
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
			j.meta.PauseMessage = "Some files could not be processed yet. Continue to try them again."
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
func (j *job) process(item JobItem) (ItemResult, error) {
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
		return done("failed", "Program files like .exe cannot be attached.", nil, "")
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
		return done("failed", "The record no longer exists, or this Apricot user cannot see it.", nil, "")
	}
	if toInt(rec.Attributes["form_id"]) != j.spec.FormID {
		return done("failed", "This record is on a different form.", nil, "")
	}
	existing := attachedFile(rec.Attributes, item.FieldID)
	if existing != nil && sameFile(existing, item.Name, item.Size) {
		return done("already", "The record already has this file.", existing, "")
	}
	if existing != nil && !j.spec.ReplaceExisting {
		return done("skipped", fmt.Sprintf("Skipped: the record already has %q.", existing.Filename), existing, "")
	}

	// 2. Get the file.
	data, fetchedName, err := readLocationFile(j.location(item), item.Path)
	if err != nil {
		if systemic, msg, _ := classify(err); systemic {
			return ItemResult{}, &systemicError{msg}
		}
		var fe *FileError
		if errors.As(err, &fe) {
			return done("failed", fe.Msg, nil, "")
		}
		return done("failed", err.Error(), nil, "")
	}
	name := item.Name
	// Web links often end in an ID: prefer the server's file name when ours has no extension.
	if fileExtension(name) == "" && fileExtension(fetchedName) != "" {
		name = fetchedName
	}
	if len(data) > maxUploadBytes {
		return done("failed", "This file is larger than the 10 MB limit.", nil, "")
	}
	if len(data) == 0 {
		return done("failed", "This file is empty (0 bytes).", nil, "")
	}

	// 3. Upload.
	if err := c.uploadAttachment(item.RecordID, item.FieldID, data, name); err != nil {
		systemic, msg, rejectedType := classify(err)
		if systemic {
			return ItemResult{}, &systemicError{msg}
		}
		if rejectedType && ext != "" {
			j.mu.Lock()
			j.rejectedExts[ext] = true
			j.mu.Unlock()
		}
		return done("failed", msg, nil, "")
	}

	// 4. Read it back to prove it is there.
	after, err := c.getRecord(item.RecordID)
	if err != nil {
		return ItemResult{}, err
	}
	var afterFile *AttachedFile
	if after != nil {
		afterFile = attachedFile(after.Attributes, item.FieldID)
	}
	if afterFile == nil {
		return done("not_verified", "Apricot accepted the upload, but the file is not on the record.", nil, "")
	}
	if simplify(afterFile.Filename) == simplify(name) || (afterFile.Size != nil && *afterFile.Size == int64(len(data))) {
		return done("verified", "", afterFile, "")
	}
	return done("not_verified", fmt.Sprintf("Apricot accepted the upload, but the record shows %q.", afterFile.Filename), afterFile, "")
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
	entries, _ := os.ReadDir(runsDir())
	for _, e := range entries {
		id := e.Name()
		b, err := os.ReadFile(filepath.Join(runsDir(), id, "run.json"))
		if err != nil {
			continue
		}
		var saved struct {
			Meta jobMeta `json:"meta"`
			Spec JobSpec `json:"spec"`
		}
		if err := json.Unmarshal(b, &saved); err != nil {
			fmt.Printf("  The saved upload %s cannot be read: %v\n", id, err)
			continue
		}
		j := &job{meta: saved.Meta, spec: saved.Spec, results: map[int]ItemResult{}, inProgress: map[int]bool{}, rejectedExts: map[string]bool{}}
		if f, err := os.Open(filepath.Join(runsDir(), id, "results.jsonl")); err == nil {
			sc := bufio.NewScanner(f)
			sc.Buffer(make([]byte, 1024*1024), 4*1024*1024)
			for sc.Scan() {
				var r ItemResult
				if json.Unmarshal(sc.Bytes(), &r) == nil {
					j.results[r.N] = r
				} // A half-written last line from a crash is ignored; that file gets done again.
			}
			f.Close()
		}
		if j.meta.State == "running" || (j.meta.State == "paused" && j.meta.PausedReason != nil && *j.meta.PausedReason == "error") {
			j.meta.State = "interrupted"
			j.meta.AutoResumeAt = nil
			j.saveMeta()
		}
		jobs[id] = j
	}
	keep := map[string]bool{}
	for _, j := range jobs {
		if j.meta.State != "done" {
			for _, id := range stagesOf(j.spec) {
				keep[id] = true
			}
		}
	}
	cleanStaging(keep)
}

func createJob(spec JobSpec) (JobSummary, error) {
	conn := getConnection(spec.ConnectionID)
	if conn == nil {
		return JobSummary{}, fileErr("This connection no longer exists.")
	}
	if len(spec.Items) == 0 {
		return JobSummary{}, fileErr("There are no files to upload.")
	}
	id := time.Now().UTC().Format("2006-01-02") + "-" + newID()[:8]
	for n := range spec.Items {
		spec.Items[n].N = n
	}
	j := &job{
		meta:    jobMeta{ID: id, CreatedAt: nowISO(), State: "ready", ConnectionName: conn.Name, Environment: conn.Environment},
		spec:    spec,
		results: map[int]ItemResult{}, inProgress: map[int]bool{}, rejectedExts: map[string]bool{},
	}
	if err := os.MkdirAll(j.dir(), 0o755); err != nil {
		return JobSummary{}, err
	}
	j.mu.Lock()
	j.saveMeta()
	j.mu.Unlock()
	jobsMu.Lock()
	jobs[id] = j
	jobsMu.Unlock()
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
	jobsMu.Lock()
	delete(jobs, id)
	jobsMu.Unlock()
	for _, s := range stagesOf(j.spec) {
		removeStage(s)
	}
	return os.RemoveAll(j.dir())
}
