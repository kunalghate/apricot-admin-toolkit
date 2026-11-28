package main

// One way to list and read files, wherever they live.

import (
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// ── Files dragged onto the page ──
// Browsers do not reveal where dropped files live, so they are copied into the toolkit's own
// folder. A long upload then keeps going even if the page is closed or refreshed.

func stagingRoot() string {
	d := filepath.Join(dataDir(), "dropped-files")
	_ = os.MkdirAll(d, 0o755)
	return d
}

var reStageID = regexp.MustCompile(`(?i)^[a-z0-9-]{8,64}$`)

func stageDir(stageID string) (string, error) {
	if !reStageID.MatchString(stageID) {
		return "", fileErr("The folder of dropped files is not valid.")
	}
	return filepath.Join(stagingRoot(), stageID), nil
}

func stageFile(stageID, relPath string, r io.Reader) error {
	parts := []string{}
	for _, p := range strings.Split(strings.ReplaceAll(relPath, `\`, "/"), "/") {
		if p != "" && p != "." && p != ".." {
			parts = append(parts, p)
		}
	}
	if len(parts) == 0 {
		return fileErr("The file does not have a name.")
	}
	dir, err := stageDir(stageID)
	if err != nil {
		return err
	}
	full, err := resolveIn(dir, strings.Join(parts, "/"))
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return err
	}
	f, err := os.Create(full)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(f, r)
	return err
}

func removeStage(stageID string) {
	if dir, err := stageDir(stageID); err == nil {
		_ = os.RemoveAll(dir)
	}
}

// cleanStaging removes dropped-file copies nobody needs. keep = folders of unfinished uploads.
func cleanStaging(keep map[string]bool) {
	entries, err := os.ReadDir(stagingRoot())
	if err != nil {
		return
	}
	for _, e := range entries {
		if keep[e.Name()] {
			continue
		}
		full := filepath.Join(stagingRoot(), e.Name())
		if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > 14*24*time.Hour {
			_ = os.RemoveAll(full)
		}
	}
}

// ── Listing and reading ──

func scanLocation(loc FileLocation, progress func(int)) ([]FileRef, bool, error) {
	switch loc.Kind {
	case "computer":
		return scanComputer(loc.Root, progress)
	case "dropped":
		dir, err := stageDir(loc.StageID)
		if err != nil {
			return nil, false, err
		}
		return scanComputer(dir, progress)
	case "zip":
		return scanZip(loc.File)
	case "server":
		return scanServer(loc.ServerID, loc.Root, progress)
	case "web":
		return []FileRef{}, false, nil
	}
	return nil, false, fileErr("Unknown file location.")
}

// readLocationFile reads one file. Paths that are web links are downloaded, whatever the location.
func readLocationFile(loc FileLocation, p string) ([]byte, string, error) {
	if isURL(p) {
		return readWeb(p)
	}
	name := path.Base(strings.ReplaceAll(p, `\`, "/"))
	switch loc.Kind {
	case "computer":
		full, err := resolveIn(loc.Root, p)
		if err != nil {
			return nil, "", err
		}
		b, err := readLocal(full)
		return b, name, err
	case "dropped":
		dir, err := stageDir(loc.StageID)
		if err != nil {
			return nil, "", err
		}
		full, err := resolveIn(dir, p)
		if err != nil {
			return nil, "", err
		}
		b, err := readLocal(full)
		return b, name, err
	case "zip":
		b, err := readZip(loc.File, p)
		return b, name, err
	case "server":
		b, err := readServer(loc.ServerID, loc.Root, p)
		return b, name, err
	case "web":
		return nil, "", fileErr("This row does not have a web link.")
	}
	return nil, "", fileErr("Unknown file location.")
}
