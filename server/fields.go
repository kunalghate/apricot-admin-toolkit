package main

import (
	"regexp"
	"strings"
)

// Apricot field type IDs we rely on (verified live 2026-11-25).
const (
	fieldTypeName  = 5   // stored as field_<id>_first / field_<id>_last
	fieldTypeAttach = 29 // Attach Doc: one file per record
	fieldTypeImage = 72  // Image: same upload endpoint as Attach Doc
)

// Field types a user can identify records by.
var simpleValueTypes = map[int]bool{1: true, 2: true, 7: true, 11: true, 16: true, 17: true, 19: true, 30: true}

var imageExtensions = map[string]bool{"jpg": true, "jpeg": true, "png": true, "gif": true, "bmp": true, "webp": true, "tif": true, "tiff": true}

var riskyExtensions = map[string]bool{"exe": true, "msi": true, "bat": true, "cmd": true, "com": true, "scr": true, "js": true, "vbs": true, "ps1": true, "sh": true, "app": true, "dmg": true, "jar": true}

// The v1 gateway rejects request bodies over 10,485,760 bytes (413). Leave room for the multipart wrapper.
const maxUploadBytes = 10_485_760 - 64*1024

// maxScanFiles is the upper limit for one listing.
const maxScanFiles = 100_000

func fileExtension(name string) string {
	i := strings.LastIndex(name, ".")
	if i <= 0 {
		return ""
	}
	return strings.ToLower(name[i+1:])
}

func isImageFile(name string) bool { return imageExtensions[fileExtension(name)] }

func isBlockedFile(name string) bool { return riskyExtensions[fileExtension(name)] }

func isIdentifierCandidate(f FieldInfo) bool { return f.Active && simpleValueTypes[f.TypeID] }

// sameValue compares a stored attribute with a looked-up value.
func sameValue(stored any, wanted, kind string) bool {
	s := strings.TrimSpace(stringify(stored))
	if kind == "date" {
		if len(s) > 10 {
			s = s[:10]
		}
		return s == wanted
	}
	return strings.EqualFold(s, wanted)
}

var nonAlnum = regexp.MustCompile(`[^a-z0-9]`)

func simplify(s string) string { return nonAlnum.ReplaceAllString(strings.ToLower(s), "") }

// isJunkName: files that operating systems and Office create on their own; never upload these.
func isJunkName(name string) bool {
	n := strings.ToLower(name)
	return n == ".ds_store" || n == "thumbs.db" || n == "desktop.ini" || strings.HasPrefix(n, "~$") || strings.HasPrefix(n, "._")
}
