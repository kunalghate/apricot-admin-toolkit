package main

// Never create a row twice, whatever goes wrong and whenever. These tests run whole record uploads and
// cut the power at every step, or take Apricot down for hours, then count the records in Apricot.
//
// Time is testing/synctest's fake clock, so hours take no time. For that clock to move, nothing may wait for
// the real world: Apricot is called directly instead of over a socket, and caffeinate isn't started.

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

var errPowerOff = errors.New("the power is off")

// power counts steps: every database call and every request to Apricot. After dieAt steps nothing works.
type power struct {
	mu           sync.Mutex
	steps, dieAt int
	// forgetLog is sabotage: the create log pretends to save. It shows that the tests notice duplicates.
	forgetLog bool
}

func (p *power) step() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.dieAt > 0 && p.steps >= p.dieAt {
		return false
	}
	p.steps++
	return true
}

func (p *power) off() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.dieAt > 0 && p.steps >= p.dieAt
}

// ── The database of a computer that can lose power: what was saved stays, nothing more gets in ──

type powerConnector struct {
	drv driver.Driver
	dsn string
	p   *power
}

func (c powerConnector) Driver() driver.Driver { return c.drv }
func (c powerConnector) Connect(context.Context) (driver.Conn, error) {
	conn, err := c.drv.Open(c.dsn)
	if err != nil {
		return nil, err
	}
	return &powerConn{conn, c.p}, nil
}

type powerConn struct {
	driver.Conn
	p *power
}

func (c *powerConn) ExecContext(ctx context.Context, q string, args []driver.NamedValue) (driver.Result, error) {
	if !c.p.step() {
		return nil, errPowerOff
	}
	if c.p.forgetLog && strings.HasPrefix(q, "INSERT INTO create_events") {
		return driver.RowsAffected(1), nil
	}
	return c.Conn.(driver.ExecerContext).ExecContext(ctx, q, args)
}

func (c *powerConn) QueryContext(ctx context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	if !c.p.step() {
		return nil, errPowerOff
	}
	return c.Conn.(driver.QueryerContext).QueryContext(ctx, q, args)
}

func (c *powerConn) PrepareContext(ctx context.Context, q string) (driver.Stmt, error) {
	if !c.p.step() {
		return nil, errPowerOff
	}
	return c.Conn.(driver.ConnPrepareContext).PrepareContext(ctx, q)
}

func (c *powerConn) BeginTx(ctx context.Context, opts driver.TxOptions) (driver.Tx, error) {
	if !c.p.step() {
		return nil, errPowerOff
	}
	tx, err := c.Conn.(driver.ConnBeginTx).BeginTx(ctx, opts)
	return powerTx{tx, c.p}, err
}

type powerTx struct {
	driver.Tx
	p *power
}

func (t powerTx) Commit() error {
	if !t.p.step() {
		_ = t.Tx.Rollback()
		return errPowerOff
	}
	return t.Tx.Commit()
}

// openPowerDatabase makes database() use toolkit.db through the power supply.
func openPowerDatabase(t *testing.T, p *power) {
	t.Helper()
	resetDatabase()
	plain, err := sql.Open("sqlite", "")
	if err != nil {
		t.Fatal(err)
	}
	drv := plain.Driver()
	plain.Close()
	dbOnce.Do(func() { dbConn = sql.OpenDB(powerConnector{drv, dbDSN(), p}) })
	if err := migrateSchema(dbConn); err != nil {
		t.Fatal(err)
	}
}

// ── Apricot, at the other end of a line that can go dead ──

type powerLine struct {
	fake             *fakeApricot
	p                *power
	downFrom, downTo time.Time
}

func (l *powerLine) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.Body != nil {
		defer req.Body.Close()
	}
	time.Sleep(50 * time.Millisecond)
	if !l.p.step() {
		return nil, errPowerOff
	}
	w := httptest.NewRecorder()
	if now := time.Now(); now.After(l.downFrom) && now.Before(l.downTo) {
		w.WriteHeader(503)
		return w.Result(), nil
	}
	l.fake.handler(w, req)
	// The power can also go between Apricot making the record and its answer arriving.
	if req.Method == "POST" && strings.HasSuffix(req.URL.Path, "/records") && !l.p.step() {
		return nil, errPowerOff
	}
	return w.Result(), nil
}

// ── One upload, from start to end ──

const lastNames = "Row%d"

type powerRun struct {
	t    *testing.T
	fake *fakeApricot
	p    *power
	line *powerLine
	rows int
	id   string
}

// inPowerTest prepares an upload of some rows, every third with a lost answer when lose is set, and runs fn on the fake clock.
func inPowerTest(t *testing.T, rows int, lose bool, fn func(r *powerRun)) {
	t.Helper()
	dir, err := os.MkdirTemp(t.TempDir(), "data")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("APRICOT_TOOLKIT_DATA", dir)
	t.Setenv("APRICOT_API_BASE", "http://apricot.test")
	// Someone already keeps the computer awake, so no caffeinate is started.
	awakeMu.Lock()
	awakeHolds++
	awakeMu.Unlock()
	client, stdout := httpClient, os.Stdout
	null, _ := os.OpenFile(os.DevNull, os.O_WRONLY, 0)
	os.Stdout = null // every cut prints that the data folder can't be written
	defer func() {
		httpClient, os.Stdout = client, stdout
		null.Close()
		awakeMu.Lock()
		awakeHolds--
		awakeMu.Unlock()
		resetDatabase()
		forgetClient("test-conn")
		jobsMu.Lock()
		jobs = map[string]*job{}
		jobsMu.Unlock()
	}()
	synctest.Test(t, func(t *testing.T) {
		fake := &fakeApricot{records: map[int]map[string]any{}, loseAnswer: map[string]bool{}, loseUpdate: map[int]bool{}, noDuplicateCheck: true}
		r := &powerRun{t: t, fake: fake, p: &power{}, rows: rows}
		r.line = &powerLine{fake: fake, p: r.p}
		httpClient = &http.Client{Timeout: 3 * time.Minute, Transport: r.line}
		openPowerDatabase(t, r.p)
		defer resetDatabase()
		conn := storedConnection{Connection: Connection{ID: "test-conn", Name: "Test", CreatedAt: nowISO()}, ClientID: "id"}
		if err := insertConnection(database(), conn); err != nil {
			t.Fatal(err)
		}
		c := newApricotClient(dir, "id", "secret")
		clientsMu.Lock()
		clients["test-conn"] = c
		clientsMu.Unlock()
		var list [][]string
		for i := range rows {
			name := fmt.Sprintf(lastNames, i)
			list = append(list, []string{"Jane", name, "2010-03-04", "Football"})
			if lose && i%3 == 0 {
				fake.loseAnswer[name] = true
			}
		}
		r.id = startLoad(t, c, checkRows(t, c, csvOf(list...), testMapping)).meta.ID
		fn(r)
	})
}

// run starts the upload and waits until it's done, the power is off, or the time is up. Nothing of it is left running.
func (r *powerRun) run(limit time.Duration) JobSummary {
	// One connection: SQLite sleeps when two write at once, and does so while the job's lock is held. The fake
	// clock can't move while someone waits for a lock, so that sleep would never end.
	database().SetMaxOpenConns(1)
	j := getJob(r.id)
	j.start(0)
	for end := time.Now().Add(limit); time.Now().Before(end) && j.summary().State != "done" && !r.p.off(); {
		time.Sleep(200 * time.Millisecond)
	}
	s := j.summary()
	// The program is gone now: let what it was doing run into the dead line and database, and end.
	j.pause("user", "")
	for {
		j.mu.Lock()
		if j.autoTimer != nil {
			j.autoTimer.Stop()
		}
		busy := j.runnerDone != nil
		j.mu.Unlock()
		if !busy {
			return s
		}
		time.Sleep(time.Second)
	}
}

// restart is a new start of the toolkit: only what the database holds is left.
func (r *powerRun) restart() {
	r.p.mu.Lock()
	r.p.dieAt = 0
	r.p.mu.Unlock()
	openPowerDatabase(r.t, r.p)
	jobsMu.Lock()
	jobs = map[string]*job{}
	jobsMu.Unlock()
	loadJobs()
}

// wrong lists every row that isn't in Apricot exactly once, and anything else that isn't as it should be.
func (r *powerRun) wrong(s JobSummary) []string {
	var out []string
	count := map[string]int{}
	for _, rec := range r.fake.records {
		count[stringify(rec["field_1_last"])]++
	}
	for i := range r.rows {
		if n := count[fmt.Sprintf(lastNames, i)]; n != 1 {
			out = append(out, fmt.Sprintf("row %d is in Apricot %d times", i, n))
		}
	}
	if s.State != "done" || s.Counts["created"] != r.rows {
		out = append(out, fmt.Sprintf("the upload is %s with %v", s.State, s.Counts))
	}
	return out
}

// cutEverywhere runs the upload once for each step it has, and cuts the power at that step.
func cutEverywhere(t *testing.T, rows int, lose, forgetLog bool) (cuts int, wrong []string) {
	t.Helper()
	for at := 1; ; at++ {
		finished := false
		inPowerTest(t, rows, lose, func(r *powerRun) {
			r.p.mu.Lock()
			r.p.dieAt, r.p.forgetLog = r.p.steps+at, forgetLog
			r.p.mu.Unlock()
			s := r.run(6 * time.Hour)
			finished = !r.p.off()
			if !finished {
				r.restart()
				s = r.run(6 * time.Hour)
			}
			for _, w := range r.wrong(s) {
				wrong = append(wrong, fmt.Sprintf("power cut at step %d: %s", at, w))
			}
		})
		if finished {
			return at - 1, wrong
		}
		if at > 1000 {
			t.Fatal("the upload never got to its end")
		}
	}
}

func TestPowerCutAtEveryStep(t *testing.T) {
	for _, lose := range []bool{false, true} {
		cuts, wrong := cutEverywhere(t, 6, lose, false)
		t.Logf("lost answers %v: %d power cuts", lose, cuts)
		if cuts < 20 {
			t.Errorf("only %d steps: the test doesn't see the database or Apricot any more", cuts)
		}
		for _, w := range wrong {
			t.Error(w)
		}
	}
}

// Without the create log, the same power cuts must make duplicates. If they don't, the test above proves nothing.
func TestPowerCutTestNoticesDuplicates(t *testing.T) {
	_, wrong := cutEverywhere(t, 6, true, true)
	twice := 0
	for _, w := range wrong {
		if strings.HasSuffix(w, " 2 times") {
			twice++
		}
	}
	t.Logf("%d rows created twice", twice)
	if twice == 0 {
		t.Fatal("the create log was off, but no duplicates were found")
	}
}

// Apricot is down for almost three hours at night. The upload waits, tries again by itself and finishes.
func TestThreeHourOutage(t *testing.T) {
	inPowerTest(t, 60, true, func(r *powerRun) {
		start := time.Now()
		r.line.downFrom, r.line.downTo = start.Add(500*time.Millisecond), start.Add(175*time.Minute)
		s := r.run(8 * time.Hour)
		if w := r.wrong(s); len(w) > 0 {
			t.Error(strings.Join(w, "\n"))
		}
		took := time.Since(start)
		t.Logf("finished after %s", took.Round(time.Minute))
		if took < 175*time.Minute {
			t.Error("it finished during the outage")
		}
	})
}
