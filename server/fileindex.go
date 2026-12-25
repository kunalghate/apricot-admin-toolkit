package main

// Files named in a spreadsheet's file columns. A cell may hold a path inside the chosen location
// ("2019/consent.pdf"), a full path ("C:\Exports\2019\consent.pdf"), or only a file name while the
// file sits in a subfolder. When a record upload is created, the server lists each location once and
// keeps an index (file name and path, without case) next to the upload, so a million rows don't need
// a million folder searches.

import (
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
)

func fileIndexDir() string {
	d := filepath.Join(dataDir(), "file-index")
	_ = os.MkdirAll(d, 0o755)
	return d
}

func fileIndexPath(jobID string) string { return filepath.Join(fileIndexDir(), jobID+".json") }

// fileIndex: location number → lower-case path or name → path. A name found in several folders maps
// to "" (it can't be told apart). rootKey holds the chosen folder's own path, for full paths inside it.
type fileIndex map[string]map[string]string

const rootKey = "root:"

// reFullPath: C:/…, //server/share/… or /… (after slashed), whatever computer the toolkit runs on.
var reFullPath = regexp.MustCompile(`^([A-Za-z]:)?/`)

// rootOf is the chosen folder's path as cells are compared with it, "" for places without one.
func rootOf(loc FileLocation) string {
	if loc.Kind != "computer" && loc.Kind != "server" {
		return ""
	}
	return strings.ToLower(strings.TrimRight(slashed(cleanPath(loc.Root)), "/"))
}

func slashed(p string) string { return strings.ReplaceAll(p, "\\", "/") }

func buildFileIndex(locations []FileLocation) (fileIndex, error) {
	idx := fileIndex{}
	for i, loc := range locations {
		if loc.Kind == "web" {
			continue
		}
		refs, _, err := scanLocation(loc, func(int) {})
		if err != nil {
			return nil, err
		}
		m := map[string]string{rootKey: rootOf(loc)}
		for _, r := range refs {
			p := slashed(r.Path)
			m[strings.ToLower(p)] = p
			name := strings.ToLower(path.Base(p))
			if old, ok := m["name:"+name]; ok && old != p {
				m["name:"+name] = ""
			} else {
				m["name:"+name] = p
			}
		}
		idx[strconv.Itoa(i)] = m
	}
	return idx, nil
}

func saveFileIndex(jobID string, idx fileIndex) error {
	b, err := json.Marshal(idx)
	if err != nil {
		return err
	}
	return os.WriteFile(fileIndexPath(jobID), b, 0o600)
}

var (
	fileIndexMu    sync.Mutex
	fileIndexCache = map[string]fileIndex{}
)

// resolve finds the file a cell names in a location. problem is "" when found, "missing" when the
// location has no such file, "ambiguous" when only its name fits and several folders have that name.
// A full path must be a file inside the location. It's never matched by name alone: C:\Ana\consent.pdf
// and C:\Ben\consent.pdf are two people's files, and nobody sees the match before the upload.
func (idx fileIndex) resolve(loc int, cell string) (path string, problem string) {
	cell = slashed(cleanPath(cell))
	if isURL(cell) {
		return cell, ""
	}
	m := idx[strconv.Itoa(loc)]
	if m == nil {
		return cell, "" // no index (a web location): use the cell as it is
	}
	key := strings.ToLower(strings.TrimPrefix(cell, "./"))
	if root := m[rootKey]; root != "" {
		key = strings.TrimPrefix(key, root+"/")
	}
	key = strings.TrimPrefix(key, "/") // "/2019/consent.pdf", or the whole drive or file server is chosen
	if p, ok := m[key]; ok && key != rootKey {
		return p, ""
	}
	if reFullPath.MatchString(cell) {
		return "", "missing"
	}
	p, ok := m["name:"+pathBase(key)]
	switch {
	case ok && p != "":
		return p, ""
	case ok:
		return "", "ambiguous"
	}
	return "", "missing"
}

func pathBase(p string) string { return path.Base(p) }

// fileIndexFor reads a saved index (of a check or an upload) once, then from memory.
func fileIndexFor(key string) fileIndex {
	fileIndexMu.Lock()
	defer fileIndexMu.Unlock()
	idx, ok := fileIndexCache[key]
	if !ok {
		if b, err := os.ReadFile(fileIndexPath(key)); err == nil {
			_ = json.Unmarshal(b, &idx)
		}
		fileIndexCache[key] = idx
	}
	return idx
}

// resolveFile finds the file a cell names, in the upload's own index.
func (j *job) resolveFile(loc int, cell string) (string, bool) {
	p, problem := fileIndexFor(j.meta.ID).resolve(loc, cell)
	return p, problem == ""
}

// copyFileIndex gives an upload the index its check made, so the folders aren't searched twice.
func copyFileIndex(from, to string) error {
	b, err := os.ReadFile(fileIndexPath(from))
	if err != nil {
		return nil // the check had no file columns
	}
	return os.WriteFile(fileIndexPath(to), b, 0o600)
}

func removeFileIndex(jobID string) {
	fileIndexMu.Lock()
	delete(fileIndexCache, jobID)
	fileIndexMu.Unlock()
	_ = os.Remove(fileIndexPath(jobID))
}
