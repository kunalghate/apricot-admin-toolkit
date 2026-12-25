package main

// Spreadsheets for record uploads: delimited text files (CSV, tab- or pipe-separated) only.
// When a file is picked, the toolkit keeps its own copy as clean UTF-8 CSV in the data folder,
// so it doesn't depend on where the user's file lives. The data stays in that file; the database
// only knows its name, columns and row count. Every later step reads the copy from top to bottom,
// so a million rows use as little memory as ten.

import (
	"bufio"
	"bytes"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"
)

const maxSheetBytes = 2 << 30 // 2 GB

type SheetInfo struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	Size      int64      `json:"size"`
	Columns   []string   `json:"columns"`
	RowCount  int        `json:"rowCount"`
	Delimiter string     `json:"delimiter"`
	Encoding  string     `json:"encoding"`
	Sample    [][]string `json:"sample,omitempty"`
	CreatedAt string     `json:"createdAt"`
}

func sheetsDir() string {
	d := filepath.Join(dataDir(), "sheets")
	_ = os.MkdirAll(d, 0o755)
	return d
}

func sheetPath(id string) string { return filepath.Join(sheetsDir(), id+".csv") }

// importSheet saves a picked file as the toolkit's own UTF-8 CSV copy.
func importSheet(name string, body io.Reader) (SheetInfo, error) {
	if ext := strings.ToLower(filepath.Ext(name)); ext == ".xlsx" || ext == ".xls" || ext == ".xlsm" || ext == ".ods" {
		return SheetInfo{}, fileErr("This is an Excel file. In Excel, choose File > Save As > CSV UTF-8, then select the CSV file here.")
	}
	id := newID()
	raw := filepath.Join(sheetsDir(), id+".upload")
	defer os.Remove(raw)
	f, err := os.Create(raw)
	if err != nil {
		return SheetInfo{}, err
	}
	size, err := io.Copy(f, io.LimitReader(body, maxSheetBytes+1))
	f.Close()
	if err != nil {
		return SheetInfo{}, fileErr("The file couldn't be read.")
	}
	if size > maxSheetBytes {
		return SheetInfo{}, fileErr("This file is larger than 2 GB. Split it into smaller files.")
	}
	if size == 0 {
		return SheetInfo{}, fileErr("This file is empty.")
	}

	in, err := os.Open(raw)
	if err != nil {
		return SheetInfo{}, err
	}
	defer in.Close()
	head := make([]byte, 64*1024)
	n, _ := io.ReadFull(in, head)
	head = head[:n]
	if looksBinary(head) {
		return SheetInfo{}, fileErr("This doesn't look like a CSV file. Save it as CSV, then select that file.")
	}
	if _, err := in.Seek(0, io.SeekStart); err != nil {
		return SheetInfo{}, err
	}
	text, encoding := decodeText(in, head)
	sample, _ := io.ReadAll(io.LimitReader(decodeOnly(head), 64*1024))
	delim := detectDelimiter(string(sample))

	r := csv.NewReader(text)
	r.Comma = delim
	r.LazyQuotes = true
	r.FieldsPerRecord = -1
	r.ReuseRecord = true

	out, err := os.Create(sheetPath(id) + ".tmp")
	if err != nil {
		return SheetInfo{}, err
	}
	w := csv.NewWriter(out) // buffered inside
	info := SheetInfo{ID: id, Name: filepath.Base(name), Size: size, Delimiter: string(delim), Encoding: encoding, CreatedAt: nowISO()}
	fail := func(e error) (SheetInfo, error) {
		_ = out.Close()
		os.Remove(sheetPath(id) + ".tmp")
		return SheetInfo{}, e
	}
	for {
		rec, err := r.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			var pe *csv.ParseError
			if errors.As(err, &pe) {
				return fail(fileErr(fmt.Sprintf("Line %d of the file can't be read as CSV.", pe.Line)))
			}
			return fail(fileErr("The file can't be read as CSV."))
		}
		row := make([]string, len(rec))
		for i, c := range rec {
			row[i] = strings.TrimPrefix(c, "\ufeff")
		}
		if info.Columns == nil {
			if allEmpty(row) {
				continue
			}
			info.Columns = headerNames(row)
		} else {
			info.RowCount++
			if len(info.Sample) < 50 {
				info.Sample = append(info.Sample, row)
			}
		}
		if len(row) == 1 && row[0] == "" {
			// The CSV writer makes this a blank line, and blank lines are skipped when the copy is read.
			w.Flush()
			if _, err := out.WriteString("\"\"\n"); err != nil {
				return fail(err)
			}
			continue
		}
		if err := w.Write(row); err != nil {
			return fail(err)
		}
	}
	w.Flush()
	if err := w.Error(); err != nil {
		return fail(err)
	}
	if err := out.Sync(); err != nil {
		return fail(err)
	}
	if err := out.Close(); err != nil {
		return fail(err)
	}
	if info.Columns == nil {
		return fail(fileErr("This file has no header row."))
	}
	if info.RowCount == 0 {
		return fail(fileErr("This file has a header row but no rows under it."))
	}
	if err := os.Rename(sheetPath(id)+".tmp", sheetPath(id)); err != nil {
		return fail(err)
	}
	cols, _ := json.Marshal(info.Columns)
	if _, err := database().Exec("INSERT INTO sheets (id, name, size, created_at, columns, row_count, delimiter, encoding) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		id, info.Name, size, info.CreatedAt, string(cols), info.RowCount, info.Delimiter, info.Encoding); err != nil {
		os.Remove(sheetPath(id))
		return SheetInfo{}, err
	}
	return info, nil
}

func allEmpty(row []string) bool {
	for _, c := range row {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

// headerNames gives every column a name: empty headers become "Column 3", repeats get " (2)".
func headerNames(row []string) []string {
	out := make([]string, len(row))
	seen := map[string]int{}
	for i, h := range row {
		h = strings.Join(strings.Fields(h), " ")
		if h == "" {
			h = fmt.Sprintf("Column %d", i+1)
		}
		key := strings.ToLower(h)
		seen[key]++
		if seen[key] > 1 {
			h = fmt.Sprintf("%s (%d)", h, seen[key])
		}
		out[i] = h
	}
	return out
}

func looksBinary(b []byte) bool {
	if bytes.HasPrefix(b, []byte("PK\x03\x04")) || bytes.HasPrefix(b, []byte{0xD0, 0xCF, 0x11, 0xE0}) {
		return true // a zip (xlsx) or an old Office file
	}
	if bytes.HasPrefix(b, []byte{0xFF, 0xFE}) || bytes.HasPrefix(b, []byte{0xFE, 0xFF}) {
		return false // UTF-16 text has zero bytes
	}
	return bytes.Count(b, []byte{0}) > len(b)/100
}

// decodeText turns the file into UTF-8: UTF-8 (with or without BOM), UTF-16 with a BOM, and
// Windows-1252 for bytes that aren't valid UTF-8 (older systems export that way).
func decodeText(r io.Reader, head []byte) (io.Reader, string) {
	switch {
	case bytes.HasPrefix(head, []byte{0xFF, 0xFE}):
		return &utf16Reader{r: bufio.NewReader(r), little: true, skip: 2}, "UTF-16"
	case bytes.HasPrefix(head, []byte{0xFE, 0xFF}):
		return &utf16Reader{r: bufio.NewReader(r), little: false, skip: 2}, "UTF-16"
	}
	enc := "UTF-8"
	if !utf8.Valid(trimPartialRune(head)) {
		enc = "Windows-1252"
	}
	return &mixedReader{r: bufio.NewReaderSize(r, 64*1024)}, enc
}

func decodeOnly(head []byte) io.Reader {
	r, _ := decodeText(bytes.NewReader(head), head)
	return r
}

func trimPartialRune(b []byte) []byte {
	for i := 0; i < 3 && len(b) > 0; i++ {
		if utf8.Valid(b) {
			return b
		}
		b = b[:len(b)-1]
	}
	return b
}

// mixedReader reads UTF-8, and reads any byte that isn't valid UTF-8 as Windows-1252.
type mixedReader struct {
	r   *bufio.Reader
	buf []byte
}

var cp1252 = [32]rune{
	'€', 0x81, '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', 0x8D, 'Ž', 0x8F,
	0x90, '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', 0x9D, 'ž', 'Ÿ',
}

func (m *mixedReader) Read(p []byte) (int, error) {
	for len(m.buf) < len(p) {
		peek, _ := m.r.Peek(4)
		if len(peek) == 0 {
			break
		}
		r, size := utf8.DecodeRune(peek)
		if r == utf8.RuneError && size <= 1 {
			b, _ := m.r.ReadByte()
			switch {
			case b >= 0x80 && b < 0xA0:
				r = cp1252[b-0x80]
			default:
				r = rune(b)
			}
			m.buf = utf8.AppendRune(m.buf, r)
			continue
		}
		_, _ = m.r.Discard(size)
		m.buf = append(m.buf, peek[:size]...)
	}
	if len(m.buf) == 0 {
		return 0, io.EOF
	}
	n := copy(p, m.buf)
	m.buf = m.buf[n:]
	return n, nil
}

type utf16Reader struct {
	r      *bufio.Reader
	little bool
	skip   int
	buf    []byte
}

func (u *utf16Reader) Read(p []byte) (int, error) {
	for u.skip > 0 {
		if _, err := u.r.ReadByte(); err != nil {
			return 0, io.EOF
		}
		u.skip--
	}
	for len(u.buf) < len(p) {
		var units []uint16
		for len(units) < 512 {
			a, err1 := u.r.ReadByte()
			b, err2 := u.r.ReadByte()
			if err1 != nil || err2 != nil {
				break
			}
			if u.little {
				units = append(units, uint16(a)|uint16(b)<<8)
			} else {
				units = append(units, uint16(a)<<8|uint16(b))
			}
		}
		if len(units) == 0 {
			break
		}
		// Keep a high surrogate for the next round, so a pair split over two rounds isn't broken.
		if last := units[len(units)-1]; last >= 0xD800 && last < 0xDC00 {
			if a, err1 := u.r.ReadByte(); err1 == nil {
				if b, err2 := u.r.ReadByte(); err2 == nil {
					if u.little {
						units = append(units, uint16(a)|uint16(b)<<8)
					} else {
						units = append(units, uint16(a)<<8|uint16(b))
					}
				}
			}
		}
		for _, r := range utf16.Decode(units) {
			u.buf = utf8.AppendRune(u.buf, r)
		}
	}
	if len(u.buf) == 0 {
		return 0, io.EOF
	}
	n := copy(p, u.buf)
	u.buf = u.buf[n:]
	return n, nil
}

// detectDelimiter picks the character that splits the first lines into the same number of columns.
func detectDelimiter(sample string) rune {
	lines := strings.Split(strings.ReplaceAll(sample, "\r\n", "\n"), "\n")
	if len(lines) > 1 {
		lines = lines[:len(lines)-1] // the last line may be cut off
	}
	if len(lines) > 30 {
		lines = lines[:30]
	}
	best, bestScore := ',', -1
	for _, d := range []rune{',', '\t', ';', '|'} {
		counts := map[int]int{}
		for _, l := range lines {
			if strings.TrimSpace(l) == "" {
				continue
			}
			counts[countOutsideQuotes(l, d)]++
		}
		// Score: how many lines share the most common non-zero count.
		score := 0
		for c, lines := range counts {
			if c > 0 && lines > score {
				score = lines
			}
		}
		if score > bestScore {
			best, bestScore = d, score
		}
	}
	return best
}

func countOutsideQuotes(line string, d rune) int {
	n, quoted := 0, false
	for _, r := range line {
		switch {
		case r == '"':
			quoted = !quoted
		case r == d && !quoted:
			n++
		}
	}
	return n
}

func getSheet(id string) (*SheetInfo, error) {
	var s SheetInfo
	var cols string
	err := database().QueryRow("SELECT id, name, size, created_at, columns, row_count, delimiter, encoding FROM sheets WHERE id = ?", id).
		Scan(&s.ID, &s.Name, &s.Size, &s.CreatedAt, &cols, &s.RowCount, &s.Delimiter, &s.Encoding)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpErr(404, "This CSV file is no longer in the toolkit. Select it again.")
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(cols), &s.Columns)
	return &s, nil
}

// sheetReader reads the rows of a saved spreadsheet in order. Row n is the n-th row under the header.
type sheetReader struct {
	f    *os.File
	r    *csv.Reader
	next int
}

func openSheet(id string) (*sheetReader, error) {
	f, err := os.Open(sheetPath(id))
	if err != nil {
		return nil, fileErr("The toolkit's copy of the CSV file is missing. Select the CSV file again.")
	}
	r := csv.NewReader(bufio.NewReaderSize(f, 256*1024))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	if _, err := r.Read(); err != nil { // the header
		f.Close()
		return nil, fileErr("The toolkit's copy of the CSV file can't be read.")
	}
	return &sheetReader{f: f, r: r}, nil
}

// row returns row n. Rows must be asked for in increasing order.
func (s *sheetReader) row(n int) ([]string, error) {
	for {
		rec, err := s.r.Read()
		if err != nil {
			return nil, err
		}
		i := s.next
		s.next++
		if i == n {
			return rec, nil
		}
		if i > n {
			return nil, fmt.Errorf("row %d was asked for after row %d", n, i)
		}
	}
}

// each calls fn for every row in order. It stops at the first error fn returns.
func (s *sheetReader) each(fn func(n int, row []string) error) error {
	for {
		rec, err := s.r.Read()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		n := s.next
		s.next++
		if err := fn(n, rec); err != nil {
			return err
		}
	}
}

func (s *sheetReader) Close() { s.f.Close() }

// sheetRowNumber is the row number the user sees in Excel: the header is row 1.
func sheetRowNumber(n int) int { return n + 2 }

func removeSheet(id string) {
	if id == "" {
		return
	}
	_, _ = database().Exec("DELETE FROM checks WHERE sheet_id = ?", id)
	_, _ = database().Exec("DELETE FROM sheets WHERE id = ?", id)
	_ = os.Remove(sheetPath(id))
}

// removeSheetIfUnused deletes a spreadsheet copy once no upload uses it.
func removeSheetIfUnused(id string) {
	if id == "" {
		return
	}
	var n int
	_ = database().QueryRow(`SELECT COUNT(*) FROM jobs WHERE kind = 'load' AND json_extract(spec, '$.load.sheetId') = ?`, id).Scan(&n)
	if n == 0 {
		removeSheet(id)
	}
}

// cleanSheets removes spreadsheets that were picked more than a week ago but never uploaded.
func cleanSheets() {
	cutoff := time.Now().Add(-7 * 24 * time.Hour).UTC().Format("2006-01-02T15:04:05.000Z")
	rows, err := database().Query(`SELECT id FROM sheets WHERE created_at < ? AND id NOT IN
		(SELECT json_extract(spec, '$.load.sheetId') FROM jobs WHERE kind = 'load')`, cutoff)
	if err != nil {
		return
	}
	var old []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			old = append(old, id)
		}
	}
	rows.Close()
	for _, id := range old {
		removeSheet(id)
	}
	// Copies whose database entry is gone (a crash during import).
	entries, _ := os.ReadDir(sheetsDir())
	for _, e := range entries {
		id := strings.TrimSuffix(strings.TrimSuffix(e.Name(), ".tmp"), ".csv")
		id = strings.TrimSuffix(id, ".upload")
		var n int
		_ = database().QueryRow("SELECT COUNT(*) FROM sheets WHERE id = ?", id).Scan(&n)
		if n == 0 {
			_ = os.Remove(filepath.Join(sheetsDir(), e.Name()))
		}
	}
}
