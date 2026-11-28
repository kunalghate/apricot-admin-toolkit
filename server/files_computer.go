package main

// Files on this computer: local folders, mapped network drives (S:\, \\server\share), and
// SharePoint/OneDrive libraries synced to the computer (they appear as normal folders).

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

var isWindows = runtime.GOOS == "windows"

// System folders that only confuse people. Some are skipped anywhere, some only at the top of a drive or home folder.
var skipAlways = map[string]bool{"$recycle.bin": true, "system volume information": true, "node_modules": true}
var skipAtTop = map[string]bool{"appdata": true, "library": true, "windows": true, "program files": true, "program files (x86)": true, "programdata": true, "applications": true, "system": true, "private": true, "bin": true, "sbin": true, "usr": true, "etc": true, "var": true, "opt": true, "cores": true, "dev": true, "volumes": true}

func isTopDir(dir string) bool {
	home, _ := os.UserHomeDir()
	return filepath.Dir(dir) == dir || filepath.Clean(dir) == filepath.Clean(home)
}

func skipDir(parent, name string) bool {
	n := strings.ToLower(name)
	return skipAlways[n] || (isTopDir(parent) && skipAtTop[n])
}

var reQuotes = regexp.MustCompile(`^["']+|["']+$`)

// cleanPath strips quotes ("Copy as path" adds them) and spaces from pasted or spreadsheet paths.
func cleanPath(p string) string {
	return strings.TrimSpace(reQuotes.ReplaceAllString(strings.TrimSpace(p), ""))
}

// withTimeout runs fn with a time limit, so a disconnected network drive does not freeze the page.
func withTimeout[T any](d time.Duration, fallback T, fn func() T) T {
	ch := make(chan T, 1)
	go func() { ch <- fn() }()
	select {
	case v := <-ch:
		return v
	case <-time.After(d):
		return fallback
	}
}

func isDir(p string) bool {
	return withTimeout(1500*time.Millisecond, false, func() bool {
		st, err := os.Stat(p)
		return err == nil && st.IsDir()
	})
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// places are the shortcuts on the left of the folder picker.
func places() []Place {
	home, _ := os.UserHomeDir()
	out := []Place{}
	add := func(label, path, kind string) {
		if path == "" {
			return
		}
		for _, p := range out {
			if p.Path == path {
				return
			}
		}
		if isDir(path) {
			out = append(out, Place{Label: label, Path: path, Kind: kind})
		}
	}
	if isWindows {
		od := os.Getenv("OneDriveCommercial")
		if od == "" {
			od = os.Getenv("OneDrive")
		}
		// Desktop and Documents are often redirected into OneDrive on work laptops.
		pick := func(name string) string {
			if od != "" && fileExists(filepath.Join(od, name)) {
				return filepath.Join(od, name)
			}
			return filepath.Join(home, name)
		}
		add("Desktop", pick("Desktop"), "desktop")
		add("Documents", pick("Documents"), "documents")
		add("Downloads", filepath.Join(home, "Downloads"), "downloads")
		add("Your folder", home, "home")
		if c := os.Getenv("OneDriveCommercial"); c != "" {
			add(filepath.Base(c), c, "cloud")
			// Synced SharePoint libraries live in a folder named after the organization, e.g. C:\Users\me\Contoso.
			if m := regexp.MustCompile(`OneDrive - (.+)$`).FindStringSubmatch(c); m != nil {
				add(fmt.Sprintf("SharePoint (%s)", m[1]), filepath.Join(home, m[1]), "cloud")
			}
		}
		if c := os.Getenv("OneDriveConsumer"); c != "" {
			add("OneDrive (personal)", c, "cloud")
		}
		// Drive letters, including mapped network drives, checked in parallel with a time limit.
		letters := "CDEFGHIJKLMNOPQRSTUVWXYZ"
		found := make([]bool, len(letters))
		done := make(chan struct{}, len(letters))
		for i := range letters {
			go func(i int) {
				found[i] = isDir(string(letters[i]) + `:\`)
				done <- struct{}{}
			}(i)
		}
		for range letters {
			<-done
		}
		for i, ok := range found {
			if ok {
				l := string(letters[i])
				kind := "network"
				if l == "C" {
					kind = "drive"
				}
				out = append(out, Place{Label: l + ": drive", Path: l + `:\`, Kind: kind})
			}
		}
	} else {
		add("Desktop", filepath.Join(home, "Desktop"), "desktop")
		add("Documents", filepath.Join(home, "Documents"), "documents")
		add("Downloads", filepath.Join(home, "Downloads"), "downloads")
		add("Your folder", home, "home")
		// OneDrive and SharePoint on a Mac sync into ~/Library/CloudStorage.
		cloud := filepath.Join(home, "Library", "CloudStorage")
		if entries, err := os.ReadDir(cloud); err == nil {
			for _, e := range entries {
				name := e.Name()
				label := name
				for _, pre := range []struct{ from, to string }{{"OneDrive-SharedLibraries-", "SharePoint ("}, {"OneDrive-", "OneDrive ("}, {"GoogleDrive-", "Google Drive ("}} {
					if strings.HasPrefix(name, pre.from) {
						label = pre.to + strings.TrimPrefix(name, pre.from) + ")"
						break
					}
				}
				add(label, filepath.Join(cloud, name), "cloud")
			}
		}
		// Network shares and USB drives on a Mac.
		if entries, err := os.ReadDir("/Volumes"); err == nil {
			for _, e := range entries {
				if e.Name() != "Macintosh HD" {
					add(e.Name(), filepath.Join("/Volumes", e.Name()), "network")
				}
			}
		}
	}
	return out
}

func entryType(name string, dir bool) string {
	if dir {
		return "dir"
	}
	if strings.HasSuffix(strings.ToLower(name), ".zip") {
		return "zip"
	}
	return "file"
}

func sortEntries(entries []BrowseEntry) {
	sort.SliceStable(entries, func(i, j int) bool {
		a, b := entries[i], entries[j]
		if (a.Type == "dir") != (b.Type == "dir") {
			return a.Type == "dir"
		}
		return naturalLess(a.Name, b.Name)
	})
}

// naturalLess sorts "file2" before "file10", ignoring case.
func naturalLess(a, b string) bool {
	a, b = strings.ToLower(a), strings.ToLower(b)
	for a != "" && b != "" {
		da, db := leadingDigits(a), leadingDigits(b)
		if da != "" && db != "" {
			na, nb := strings.TrimLeft(da, "0"), strings.TrimLeft(db, "0")
			if len(na) != len(nb) {
				return len(na) < len(nb)
			}
			if na != nb {
				return na < nb
			}
			a, b = a[len(da):], b[len(db):]
			continue
		}
		if a[0] != b[0] {
			return a[0] < b[0]
		}
		a, b = a[1:], b[1:]
	}
	return len(a) < len(b)
}

func leadingDigits(s string) string {
	i := 0
	for i < len(s) && s[i] >= '0' && s[i] <= '9' {
		i++
	}
	return s[:i]
}

func browseComputer(dir string) (*BrowseResult, error) {
	d := cleanPath(dir)
	if d == "" || !filepath.IsAbs(d) {
		return nil, fileErr(`Enter the full path of the folder, for example C:\Users\you\Documents or /Users/you/Documents.`)
	}
	abs := filepath.Clean(d)
	type listing struct {
		entries []os.DirEntry
		err     error
	}
	res := withTimeout(20*time.Second, listing{err: errTimeout}, func() listing {
		e, err := os.ReadDir(abs)
		return listing{e, err}
	})
	if res.err == errTimeout {
		return nil, fileErr("This folder is taking too long to open. If it is on a network drive, check that you are connected.", "unreachable")
	}
	if res.err != nil {
		switch {
		case errors.Is(res.err, fs.ErrNotExist):
			return nil, fileErr("This folder does not exist on this computer.", "not_found")
		case errors.Is(res.err, fs.ErrPermission):
			return nil, fileErr("You do not have permission to open this folder.", "auth")
		}
		if st, err := os.Stat(abs); err == nil && !st.IsDir() {
			return nil, fileErr("This is a file, not a folder.")
		}
		return nil, fileErr(fmt.Sprintf("Cannot open this folder (%v).", res.err))
	}
	entries := []BrowseEntry{}
	sized := 0
	for _, e := range res.entries {
		name := e.Name()
		if strings.HasPrefix(name, ".") || isJunkName(name) {
			continue
		}
		if e.IsDir() {
			if !skipDir(abs, name) {
				entries = append(entries, BrowseEntry{Name: name, Type: "dir"})
			}
			continue
		}
		if !e.Type().IsRegular() {
			continue
		}
		var size *int64
		// Sizes for the first few hundred files only; enough for the picker.
		if sized < 300 {
			if info, err := e.Info(); err == nil {
				size = ptr(info.Size())
			}
			sized++
		}
		entries = append(entries, BrowseEntry{Name: name, Type: entryType(name, false), Size: size})
	}
	sortEntries(entries)
	var parent *string
	if p := filepath.Dir(abs); p != abs {
		parent = &p
	}
	return &BrowseResult{Dir: abs, Parent: parent, Entries: entries}, nil
}

var errTimeout = errors.New("timeout")

// scanComputer lists every file under a folder (recursively), with "/"-separated paths relative to it.
func scanComputer(root string, progress func(int)) ([]FileRef, bool, error) {
	base := filepath.Clean(cleanPath(root))
	if !isDir(base) {
		return nil, false, fileErr("This folder does not exist on this computer, or it cannot be opened.", "not_found")
	}
	files := []FileRef{}
	truncated := false
	var walk func(dir string, depth int)
	walk = func(dir string, depth int) {
		if truncated || depth > 25 {
			return
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		var subdirs []string
		for _, e := range entries {
			name := e.Name()
			if strings.HasPrefix(name, ".") || isJunkName(name) {
				continue
			}
			full := filepath.Join(dir, name)
			if e.IsDir() {
				if !skipDir(dir, name) {
					subdirs = append(subdirs, full)
				}
				continue
			}
			if !e.Type().IsRegular() {
				continue
			}
			if len(files) >= maxScanFiles {
				truncated = true
				return
			}
			var size *int64
			if info, err := e.Info(); err == nil {
				size = ptr(info.Size())
			}
			rel, _ := filepath.Rel(base, full)
			files = append(files, FileRef{Path: filepath.ToSlash(rel), Name: name, Size: size})
			if len(files)%64 == 0 {
				progress(len(files))
			}
		}
		progress(len(files))
		for _, s := range subdirs {
			walk(s, depth+1)
		}
	}
	walk(base, 0)
	return files, truncated, nil
}

// statPaths returns sizes for full paths (spreadsheets that list full paths). nil = not found.
func statPaths(paths []string) []*int64 {
	out := make([]*int64, len(paths))
	sem := make(chan struct{}, 64)
	done := make(chan struct{})
	for i, p := range paths {
		go func(i int, p string) {
			sem <- struct{}{}
			defer func() { <-sem; done <- struct{}{} }()
			c := cleanPath(p)
			if c == "" || !filepath.IsAbs(c) {
				return
			}
			out[i] = withTimeout[*int64](5*time.Second, nil, func() *int64 {
				st, err := os.Stat(c)
				if err != nil || !st.Mode().IsRegular() {
					return nil
				}
				return ptr(st.Size())
			})
		}(i, p)
	}
	for range paths {
		<-done
	}
	return out
}

// resolveIn resolves a file path inside a root folder and refuses anything outside it.
// root "" means the path is a full path.
func resolveIn(root, path string) (string, error) {
	if root == "" {
		c := cleanPath(path)
		if !filepath.IsAbs(c) {
			return "", fileErr("The path of this file is not a full path.")
		}
		return filepath.Clean(c), nil
	}
	base := filepath.Clean(cleanPath(root))
	full := filepath.Join(base, filepath.FromSlash(path))
	rel, err := filepath.Rel(base, full)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", fileErr("This file is not in the selected folder.")
	}
	return full, nil
}

func readLocal(full string) ([]byte, error) {
	st, err := os.Stat(full)
	if err != nil {
		return nil, fileErr("This file is no longer there. It may have been moved, renamed or deleted.", "not_found")
	}
	if st.Size() > maxUploadBytes {
		return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
	}
	b, err := os.ReadFile(full)
	if err != nil {
		return nil, fileErr(fmt.Sprintf("This file cannot be read (%v).", err))
	}
	return b, nil
}
