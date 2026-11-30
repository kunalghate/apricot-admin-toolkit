package main

// Downloads for record uploads: the customer's own spreadsheet back, row by row, with columns added.
// Both stream: the toolkit's copy of the spreadsheet is read alongside the results in the database,
// so a million rows never sit in memory.

import (
	"database/sql"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strings"
)

// errStop ends sheetReader.each early without an error.
var errStop = errors.New("stop")

// cursor walks the rows of a query ordered by n.
type cursor struct {
	rows *sql.Rows
	n    int
	vals []any
	ok   bool
}

func newCursor(query string, args []any, vals ...any) (*cursor, error) {
	rows, err := database().Query(query, args...)
	if err != nil {
		return nil, err
	}
	c := &cursor{rows: rows, vals: vals}
	c.advance()
	return c, nil
}

func (c *cursor) advance() {
	c.ok = c.rows.Next()
	if c.ok {
		if err := c.rows.Scan(append([]any{&c.n}, c.vals...)...); err != nil {
			c.ok = false
		}
	}
}

func (c *cursor) Close() { c.rows.Close() }

// problemsAt collects the check's problems for row n as one sentence per problem.
func problemsAt(c *cursor, n int, labels map[int]string) []string {
	var out []string
	for c.ok && c.n < n {
		c.advance()
	}
	for c.ok && c.n == n {
		field, message := *(c.vals[0].(*int)), *(c.vals[1].(*string))
		if l := labels[field]; l != "" {
			out = append(out, l+": "+message)
		} else {
			out = append(out, message)
		}
		c.advance()
	}
	return out
}

func fieldLabels(fields []FieldInfo) map[int]string {
	m := map[int]string{}
	for _, f := range fields {
		m[f.ID] = f.Label
	}
	return m
}

func startCSV(w io.Writer, header []string) *csv.Writer {
	_, _ = io.WriteString(w, "\ufeff") // so Excel reads the file as UTF-8
	cw := csv.NewWriter(w)
	_ = cw.Write(header)
	return cw
}

func padRow(row []string, n int) []string {
	out := make([]string, n)
	copy(out, row)
	return out
}

// writeCheckReport: every row, with what the check found.
func writeCheckReport(w io.Writer, chk *savedCheck) error {
	sheet, err := getSheet(chk.SheetID)
	if err != nil {
		return err
	}
	sr, err := openSheet(chk.SheetID)
	if err != nil {
		return err
	}
	defer sr.Close()
	var field int
	var message string
	pc, err := newCursor("SELECT n, field_id, message FROM check_problems WHERE check_id = ? ORDER BY n", []any{chk.ID}, &field, &message)
	if err != nil {
		return err
	}
	defer pc.Close()
	labels := fieldLabels(chk.Fields)
	cw := startCSV(w, append(append([]string{}, sheet.Columns...), "Toolkit check"))
	err = sr.each(func(n int, row []string) error {
		status := "Ready"
		if p := problemsAt(pc, n, labels); len(p) > 0 {
			status = strings.Join(p, " ")
		}
		return cw.Write(append(padRow(row, len(sheet.Columns)), status))
	})
	cw.Flush()
	if err != nil {
		return err
	}
	return cw.Error()
}

var loadStatusWords = map[string]string{
	"created":       "Created",
	"files_missing": "Created, files missing",
	"already":       "Already in Apricot",
	"failed":        "Not created",
	"check":         "Check in Apricot",
	"skipped":       "Skipped",
	"updated":       "Updated",
	"unchanged":     "No change",
}

// writeLoadResults: every row, with its Apricot record ID and what happened to it.
func writeLoadResults(w io.Writer, j *job) error {
	l := j.spec.Load
	sheet, err := getSheet(l.SheetID)
	if err != nil {
		return err
	}
	sr, err := openSheet(l.SheetID)
	if err != nil {
		return err
	}
	defer sr.Close()
	var status, message string
	var recordID int
	rc, err := newCursor("SELECT n, status, message, record_id FROM job_results WHERE job_id = ? ORDER BY n", []any{j.meta.ID}, &status, &message, &recordID)
	if err != nil {
		return err
	}
	defer rc.Close()
	var field int
	var pmessage string
	pc, err := newCursor("SELECT n, field_id, message FROM check_problems WHERE check_id = ? ORDER BY n", []any{l.CheckID}, &field, &pmessage)
	if err != nil {
		return err
	}
	defer pc.Close()
	labels := fieldLabels(l.Fields)
	cw := startCSV(w, append(append([]string{}, sheet.Columns...), "Apricot record ID", "Status", "Details"))
	err = sr.each(func(n int, row []string) error {
		out := padRow(row, len(sheet.Columns))
		for rc.ok && rc.n < n {
			rc.advance()
		}
		id, st, details := "", "Not created yet", ""
		if rc.ok && rc.n == n {
			if recordID > 0 {
				id = fmt.Sprint(recordID)
			}
			st, details = loadStatusWords[status], message
			if status == "failed" && l.Mapping.updating() {
				st = "Not updated"
			}
			if st == "" {
				st = status
			}
		} else if p := problemsAt(pc, n, labels); len(p) > 0 {
			st, details = "Not created: the check found a problem", strings.Join(p, " ")
			if l.Mapping.updating() {
				st = "Not updated: the check found a problem"
			}
		} else if l.Mapping.updating() {
			st = "Not updated yet"
		}
		return cw.Write(append(out, id, st, details))
	})
	cw.Flush()
	if err != nil {
		return err
	}
	return cw.Error()
}
