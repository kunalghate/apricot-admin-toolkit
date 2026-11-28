package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
)

const appName = "Apricot Admin Toolkit"

// version is set at build time: go build -ldflags "-X main.version=0.3.0".
// In development it is read from package.json.
var version = "dev"

const audience = "https://api.bonterra.network"

// issuesURL is where people get help with the toolkit. It is a community project: Bonterra does not support it.
const issuesURL = "https://github.com/kunalghate/apricot-admin-toolkit/issues"

func appVersion() string {
	if version != "dev" {
		return version
	}
	for _, p := range []string{"package.json", "../package.json"} {
		if b, err := os.ReadFile(p); err == nil {
			var pkg struct {
				Version string `json:"version"`
			}
			if json.Unmarshal(b, &pkg) == nil && pkg.Version != "" {
				return pkg.Version + "-dev"
			}
		}
	}
	return "dev"
}

func port() int {
	if p, err := strconv.Atoi(os.Getenv("APRICOT_TOOLKIT_PORT")); err == nil && p > 0 {
		return p
	}
	return 4317
}

func apiBase() string {
	if b := os.Getenv("APRICOT_API_BASE"); b != "" {
		return b
	}
	return "https://api.bonterra.network"
}

func tokenURL() string { return apiBase() + "/v1/oauth/token" }

// dataDir is the per-user folder for settings and uploads. It never needs admin rights.
func dataDir() string {
	dir := os.Getenv("APRICOT_TOOLKIT_DATA")
	if dir == "" {
		home, _ := os.UserHomeDir()
		switch runtime.GOOS {
		case "windows":
			base := os.Getenv("LOCALAPPDATA")
			if base == "" {
				base = filepath.Join(home, "AppData", "Local")
			}
			dir = filepath.Join(base, "ApricotAdminToolkit")
		case "darwin":
			dir = filepath.Join(home, "Library", "Application Support", "Apricot Admin Toolkit")
		default:
			base := os.Getenv("XDG_DATA_HOME")
			if base == "" {
				base = filepath.Join(home, ".local", "share")
			}
			dir = filepath.Join(base, "apricot-admin-toolkit")
		}
	}
	_ = os.MkdirAll(dir, 0o755)
	return dir
}
