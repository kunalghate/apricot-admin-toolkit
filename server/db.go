package main

// The toolkit's own data lives in one SQLite database, toolkit.db, in the user's data folder:
// connections, file servers, uploads with their items and results, spreadsheets, checks, and form designs.
// Secrets never go here; they stay in the OS credential store (secrets.go).
//
// Versions up to 0.3.3 wrote JSON files (connections.json, file-servers.json, runs/<id>/...).
// migrateJSON imports them once and renames them with ".migrated", so nothing is lost.

import (
	"bufio"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	_ "modernc.org/sqlite"
)

var (
	dbOnce sync.Once
	dbConn *sql.DB
	dbErr  error
)

func dbPath() string { return filepath.Join(dataDir(), "toolkit.db") }

// dbDSN: WAL lets the page read while uploads write. synchronous=FULL: the create log must survive a
// power cut, because a create that's lost from the log could be sent twice.
// auto_vacuum only works if it's set before the first table, on every connection.
func dbDSN() string {
	return "file:" + filepath.ToSlash(dbPath()) + "?_pragma=auto_vacuum(INCREMENTAL)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(10000)&_pragma=synchronous(FULL)&_pragma=foreign_keys(ON)"
}

// database opens toolkit.db the first time it's needed, creates the tables, and imports old files.
func database() *sql.DB {
	dbOnce.Do(func() {
		dbConn, dbErr = sql.Open("sqlite", dbDSN())
		if dbErr != nil {
			return
		}
		dbConn.SetMaxOpenConns(8)
		if dbErr = migrateSchema(dbConn); dbErr != nil {
			return
		}
		migrateJSON(dbConn)
	})
	if dbErr != nil {
		fmt.Println("  The toolkit can't open its database:", dbErr)
		fmt.Println("  Data folder:", dataDir())
		waitAndExit(1)
	}
	return dbConn
}

// resetDatabase closes the database so the next call opens it again (tests use a new data folder each time).
func resetDatabase() {
	if dbConn != nil {
		_ = dbConn.Close()
	}
	dbOnce, dbConn, dbErr = sync.Once{}, nil, nil
}

var schema = []string{
	// Version 1
	`CREATE TABLE connections (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, environment TEXT NOT NULL, org_id TEXT, user_label TEXT,
		client_id_hint TEXT NOT NULL, client_id TEXT NOT NULL, created_at TEXT NOT NULL);
	CREATE TABLE file_servers (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, protocol TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
		username TEXT NOT NULL, auth TEXT NOT NULL, host_key TEXT, created_at TEXT NOT NULL);
	CREATE TABLE jobs (
		id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
		meta TEXT NOT NULL, spec TEXT NOT NULL, total INTEGER NOT NULL);
	-- One row per file (attach) or per spreadsheet row (load). data is the JobItem as JSON. A record
	-- upload's values aren't here: they're read from the toolkit's copy of the spreadsheet.
	CREATE TABLE job_items (
		job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, n INTEGER NOT NULL,
		data TEXT NOT NULL, PRIMARY KEY (job_id, n)) WITHOUT ROWID;
	CREATE TABLE job_results (
		job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, n INTEGER NOT NULL,
		status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '',
		file TEXT, record_id INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, PRIMARY KEY (job_id, n)) WITHOUT ROWID;
	CREATE INDEX job_results_status ON job_results (job_id, status);
	CREATE INDEX job_results_at ON job_results (job_id, at);
	-- Record uploads: "send" before a create goes out, "created" when Apricot answers (create.go).
	CREATE TABLE create_events (
		job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, n INTEGER NOT NULL,
		ev TEXT NOT NULL, record_id INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
	CREATE INDEX create_events_item ON create_events (job_id, n);
	-- Spreadsheets the user picked. The rows stay in the toolkit's CSV copy (sheets.go), not here.
	CREATE TABLE sheets (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL,
		columns TEXT NOT NULL, row_count INTEGER NOT NULL, delimiter TEXT NOT NULL, encoding TEXT NOT NULL);
	-- A check of every row of a spreadsheet against a form and a mapping (check.go). Only problems
	-- are stored: rows without a problem have no entry.
	CREATE TABLE checks (
		id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, form_id INTEGER NOT NULL,
		sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
		mapping TEXT NOT NULL, key_fields TEXT NOT NULL, fields TEXT NOT NULL, today TEXT NOT NULL,
		created_at TEXT NOT NULL, state TEXT NOT NULL, summary TEXT);
	CREATE TABLE check_problems (
		check_id TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE, n INTEGER NOT NULL,
		field_id INTEGER NOT NULL, part TEXT NOT NULL DEFAULT '', value TEXT NOT NULL DEFAULT '',
		message TEXT NOT NULL, duplicate_of INTEGER);
	CREATE INDEX check_problems_row ON check_problems (check_id, n);
	CREATE INDEX check_problems_field ON check_problems (check_id, field_id, message);`,
	// Version 2: forms designed in the toolkit (form_designs.go). design is the page's JSON; forms
	// created in Apricot from it are listed with the connection's name at the time.
	`CREATE TABLE form_designs (
		id TEXT PRIMARY KEY, name TEXT NOT NULL, connection_id TEXT NOT NULL DEFAULT '',
		field_count INTEGER NOT NULL, design TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
	CREATE TABLE form_design_forms (
		design_id TEXT NOT NULL REFERENCES form_designs(id) ON DELETE CASCADE,
		connection_id TEXT NOT NULL, connection_name TEXT NOT NULL, environment TEXT NOT NULL,
		form_id INTEGER NOT NULL, form_guid TEXT NOT NULL, at TEXT NOT NULL);
	CREATE INDEX form_design_forms_design ON form_design_forms (design_id, at);`,
	// Version 3: Penelope documents read for the form migration (penelope.go). data is the PenelopeDoc as
	// JSON; translation is the page's PenelopeTranslation. penelope_designs says which saved designs
	// came from a document, so the Forms page can leave them out.
	`CREATE TABLE penelope_documents (
		site TEXT NOT NULL, doc_id INTEGER NOT NULL, title TEXT NOT NULL, class TEXT NOT NULL DEFAULT '',
		revision_id INTEGER NOT NULL, read_at TEXT NOT NULL, data TEXT NOT NULL, translation TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (site, doc_id));
	CREATE TABLE penelope_designs (
		design_id TEXT PRIMARY KEY, site TEXT NOT NULL, doc_id INTEGER NOT NULL, role TEXT NOT NULL);
	CREATE INDEX penelope_designs_doc ON penelope_designs (site, doc_id);`,
	// Version 4: Penelope's record types (penelope_records.go): the fields read (data, a PenelopeRecord), the
	// Tier 1 design made from them, and per connection a form already in Apricot picked instead.
	`CREATE TABLE penelope_records (
		site TEXT NOT NULL, record TEXT NOT NULL, data TEXT NOT NULL, design_id TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (site, record));
	CREATE TABLE penelope_record_forms (
		site TEXT NOT NULL, record TEXT NOT NULL, connection_id TEXT NOT NULL, form_id INTEGER NOT NULL,
		PRIMARY KEY (site, record, connection_id));`,
}

func migrateSchema(db *sql.DB) error {
	var version int
	if err := db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}

	for v := version; v < len(schema); v++ {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(schema[v]); err != nil {
			tx.Rollback()
			return fmt.Errorf("schema version %d: %w", v+1, err)
		}
		if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", v+1)); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// migrateJSON imports the JSON files of version 0.3.3 and earlier. Each file is renamed only after
// its contents are safely in the database.
func migrateJSON(db *sql.DB) {
	dir := dataDir()

	if b, err := os.ReadFile(filepath.Join(dir, "connections.json")); err == nil {
		var f struct {
			Connections     []storedConnection `json:"connections"`
			FallbackSecrets map[string]string  `json:"fallbackSecrets"`
		}
		if json.Unmarshal(b, &f) == nil {
			ok := true
			for _, c := range f.Connections {
				if err := insertConnection(db, c); err != nil {
					ok = false
					fmt.Println("  A saved connection couldn't be moved to the database:", err)
				}
			}
			// Secrets older versions kept in this file move to the credential store.
			for id, s := range f.FallbackSecrets {
				if getSecret(id) == "" {
					setSecret(id, s)
				}
			}
			if ok {
				_ = os.Rename(filepath.Join(dir, "connections.json"), filepath.Join(dir, "connections.json.migrated"))
			}
		}
	}

	if b, err := os.ReadFile(filepath.Join(dir, "file-servers.json")); err == nil {
		var list []FileServer
		if json.Unmarshal(b, &list) == nil {
			ok := true
			for _, s := range list {
				if err := insertServer(db, s); err != nil {
					ok = false
					fmt.Println("  A saved file server couldn't be moved to the database:", err)
				}
			}
			if ok {
				_ = os.Rename(filepath.Join(dir, "file-servers.json"), filepath.Join(dir, "file-servers.json.migrated"))
			}
		}
	}

	// A test build before the release imported renamed folders again on every start, as jobs with
	// IDs ending in ".migrated". Real job IDs never contain a dot: remove those copies.
	_, _ = db.Exec(`DELETE FROM jobs WHERE id LIKE '%.migrated%'`)

	runs := filepath.Join(dir, "runs")
	entries, err := os.ReadDir(runs)
	if err != nil {
		return
	}
	for _, e := range entries {
		// Folders already imported are kept as a backup with ".migrated": never import them again.
		if !e.IsDir() || strings.HasSuffix(e.Name(), ".migrated") || strings.Contains(e.Name(), ".") {
			continue
		}
		path := filepath.Join(runs, e.Name())
		if err := importRun(db, e.Name(), path); err != nil {
			fmt.Printf("  The saved upload %s couldn't be moved to the database: %v\n", e.Name(), err)
			continue
		}
		_ = os.Rename(path, path+".migrated")
	}
}

func importRun(db *sql.DB, id, path string) error {
	b, err := os.ReadFile(filepath.Join(path, "run.json"))
	if err != nil {
		return err
	}
	var saved struct {
		Meta jobMeta `json:"meta"`
		Spec JobSpec `json:"spec"`
	}
	if err := json.Unmarshal(b, &saved); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var exists int
	_ = tx.QueryRow("SELECT COUNT(*) FROM jobs WHERE id = ?", id).Scan(&exists)
	if exists > 0 {
		return nil // imported before; the folder rename didn't happen
	}
	items := saved.Spec.Items
	saved.Spec.Items = nil
	saved.Meta.ID = id
	meta, _ := json.Marshal(saved.Meta)
	spec, _ := json.Marshal(saved.Spec)
	if _, err := tx.Exec("INSERT INTO jobs (id, kind, created_at, meta, spec, total) VALUES (?, ?, ?, ?, ?, ?)", id, saved.Spec.Kind, saved.Meta.CreatedAt, string(meta), string(spec), len(items)); err != nil {
		return err
	}
	ins, err := tx.Prepare("INSERT INTO job_items (job_id, n, data) VALUES (?, ?, ?)")
	if err != nil {
		return err
	}
	for n, it := range items {
		it.N = n
		d, _ := json.Marshal(it)
		if _, err := ins.Exec(id, n, string(d)); err != nil {
			return err
		}
	}
	if f, err := os.Open(filepath.Join(path, "results.jsonl")); err == nil {
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 1024*1024), 4*1024*1024)
		for sc.Scan() {
			var r ItemResult
			if json.Unmarshal(sc.Bytes(), &r) != nil {
				continue // a half-written last line from a crash: that file gets done again
			}
			if err := saveResult(tx, id, r); err != nil {
				f.Close()
				return err
			}
		}
		f.Close()
	}
	return tx.Commit()
}

// execer is a *sql.DB or a *sql.Tx.
type execer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

func saveResult(x execer, jobID string, r ItemResult) error {
	var file any
	if r.File != nil {
		b, _ := json.Marshal(r.File)
		file = string(b)
	}
	_, err := x.Exec(`INSERT INTO job_results (job_id, n, status, message, code, file, record_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (job_id, n) DO UPDATE SET status = excluded.status, message = excluded.message, code = excluded.code,
		file = excluded.file, record_id = excluded.record_id, at = excluded.at`,
		jobID, r.N, r.Status, r.Message, r.Code, file, r.RecordID, r.At)
	return err
}

func scanResult(status, message, code string, file sql.NullString, recordID int, at string, n int) ItemResult {
	r := ItemResult{N: n, Status: status, Message: message, Code: code, RecordID: recordID, At: at}
	if file.Valid {
		var f AttachedFile
		if json.Unmarshal([]byte(file.String), &f) == nil {
			r.File = &f
		}
	}
	return r
}

// compactDatabase gives the space of removed uploads and checks back to the disk, and folds the
// write-ahead log into the database file.
func compactDatabase() {
	db := database()
	// incremental_vacuum frees pages as its rows are read, so read them all.
	if rows, err := db.Query("PRAGMA incremental_vacuum"); err == nil {
		for rows.Next() {
		}
		rows.Close()
	}
	_, _ = db.Exec("PRAGMA wal_checkpoint(TRUNCATE)")
}
