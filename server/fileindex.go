package main

// Files named in a spreadsheet's file columns. A cell may hold a path inside the chosen location
// ("2019/consent.pdf") or only a file name while the file sits in a subfolder. When a record upload
// is created, the server lists each location once and keeps an index (file name and path, without
// case) next to the upload, so a million rows don't need a million folder searches.

import (
	"encoding/json"
	"os"
	"path"
	"path/filepath"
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
// to "" (it can't be told apart).
type fileIndex map[string]map[string]string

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
		m := map[string]string{}
		for _, r := range refs {
			p := strings.ReplaceAll(r.Path, "\\", "/")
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
// location has no such file, "ambiguous" when only a name was given and several folders have it.
func (idx fileIndex) resolve(loc int, cell string) (path string, problem string) {
	cell = strings.TrimSpace(strings.ReplaceAll(cell, "\\", "/"))
	if isURL(cell) || filepath.IsAbs(cell) {
		return cell, ""
	}
	m := idx[strconv.Itoa(loc)]
	if m == nil {
		return cell, "" // no index (a web location): use the cell as it is
	}
	if p, ok := m[strings.ToLower(strings.TrimPrefix(cell, "./"))]; ok {
		return p, ""
	}
	p, ok := m["name:"+strings.ToLower(pathBase(cell))]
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
