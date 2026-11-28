package main

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestFriendlyMessage(t *testing.T) {
	cases := []struct {
		status int
		detail string
		want   string
	}{
		{400, "FilesError: field_12 File type image/heic not allowed", "does not accept this type of file (image/heic)"},
		{400, "Unknown file type", "does not recognise this file type"},
		{400, "Validation error: attachment is required", "required file field"},
		{401, "", "did not accept these credentials"},
		{413, "", "10 MB"},
		{503, "", "taking too long"},
		{0, "", "Cannot reach Apricot"},
		{418, "teapot", "Message from Apricot: teapot"},
	}
	for _, c := range cases {
		if got := friendlyMessage(c.status, c.detail); !strings.Contains(got, c.want) {
			t.Errorf("friendlyMessage(%d, %q) = %q, want it to contain %q", c.status, c.detail, got, c.want)
		}
	}
}

func TestSameValue(t *testing.T) {
	if !sameValue("Doe", "doe", "text") || sameValue("Doe", "Dee", "text") {
		t.Error("text compare should ignore case only")
	}
	if !sameValue("1950-01-01T00:00:00", "1950-01-01", "date") {
		t.Error("date compare should use the first 10 characters")
	}
	if !sameValue(json.Number("25698"), "25698", "text") {
		t.Error("numbers compare as text")
	}
}

func TestAttachedFile(t *testing.T) {
	a := map[string]any{"field_20_name": "consent.pdf", "field_20_size": json.Number("1234"), "field_21_name": "", "field_21_size": json.Number("0")}
	f := attachedFile(a, 20)
	if f == nil || f.Filename != "consent.pdf" || f.Size == nil || *f.Size != 1234 {
		t.Fatalf("got %+v", f)
	}
	if attachedFile(a, 21) != nil {
		t.Error("an empty field has no file")
	}
	if attachedFile(map[string]any{"field_5": map[string]any{"filename": "x.png"}}, 5).Filename != "x.png" {
		t.Error("object form not read")
	}
}

func TestResolveIn(t *testing.T) {
	root := filepath.Join(t.TempDir(), "export")
	if _, err := resolveIn(root, "a/b.pdf"); err != nil {
		t.Errorf("inside: %v", err)
	}
	if _, err := resolveIn(root, "../secret.txt"); err == nil {
		t.Error("escaping the folder must be refused")
	}
	if _, err := resolveIn("", "relative/path.pdf"); err == nil {
		t.Error("an empty root needs a full path")
	}
	full := "/tmp/x.pdf"
	if runtime.GOOS == "windows" {
		full = `C:\tmp\x.pdf`
	}
	if got, err := resolveIn("", `"`+full+`"`); err != nil || got != filepath.Clean(full) {
		t.Errorf("quoted full path: %q %v", got, err)
	}
}

func TestNormalizeSettings(t *testing.T) {
	s, err := normalizeSettings(map[string]any{"protocol": "sftp", "host": "sftp://files.example.org:2222/path", "username": " me "})
	if err != nil || s.Host != "files.example.org" || s.Port != 2222 || s.Username != "me" || s.Auth != "password" {
		t.Fatalf("got %+v %v", s, err)
	}
	s, _ = normalizeSettings(map[string]any{"protocol": "ftps", "host": "ftp.example.org", "username": "u"})
	if s.Port != 21 || s.Protocol != "ftps" {
		t.Errorf("ftps defaults: %+v", s)
	}
	if _, err := normalizeSettings(map[string]any{"host": "", "username": "u"}); err == nil {
		t.Error("an empty host must be refused")
	}
}

func TestNaturalLess(t *testing.T) {
	if !naturalLess("file2.pdf", "file10.pdf") || naturalLess("B", "a") {
		t.Error("natural, case-insensitive order expected")
	}
}

func TestSameFile(t *testing.T) {
	size := int64(10)
	other := int64(11)
	if !sameFile(&AttachedFile{Filename: "My File.pdf", Size: &size}, "my_file.pdf", &size) {
		t.Error("names compare without punctuation and case")
	}
	if sameFile(&AttachedFile{Filename: "a.pdf", Size: &size}, "a.pdf", &other) {
		t.Error("a different size is a different file")
	}
}

func TestClassify(t *testing.T) {
	cases := []struct {
		err      error
		systemic bool
		rejected bool
	}{
		{&ApricotError{Status: 503}, true, false},
		{&ApricotError{Status: 400, Detail: "File type x not allowed"}, false, true},
		{&ApricotError{Status: 403}, false, false},
		{fileErr("gone", "unreachable"), true, false},
		{fileErr("missing", "not_found"), false, false},
		{&systemicError{"x"}, true, false},
		{errors.New("unknown"), true, false},
	}
	for _, c := range cases {
		s, _, r := classify(c.err)
		if s != c.systemic || r != c.rejected {
			t.Errorf("classify(%v) = %v %v, want %v %v", c.err, s, r, c.systemic, c.rejected)
		}
	}
}

func TestFileLocationJSON(t *testing.T) {
	b, _ := json.Marshal(FileLocation{Kind: "computer", Root: ""})
	if string(b) != `{"kind":"computer","root":""}` {
		t.Errorf("computer: %s", b)
	}
	b, _ = json.Marshal(FileLocation{Kind: "web", Root: "ignored"})
	if string(b) != `{"kind":"web"}` {
		t.Errorf("web: %s", b)
	}
}
