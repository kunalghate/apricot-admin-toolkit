package main

// Secrets (Apricot client secrets, SFTP/FTP passwords and keys) go into the OS credential store:
// Windows Credential Manager or the macOS Keychain. The service name and item names are the
// same as the earlier version used, so saved secrets carry over. If the store is unavailable,
// secrets fall back to a file in the user's own data folder, readable only by them.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"github.com/zalando/go-keyring"
)

const secretService = "Apricot Admin Toolkit"

var fallbackMu sync.Mutex

func fallbackPath() string { return filepath.Join(dataDir(), "secrets.json") }

func readFallback() map[string]string {
	m := map[string]string{}
	if b, err := os.ReadFile(fallbackPath()); err == nil {
		_ = json.Unmarshal(b, &m)
	}
	return m
}

func setSecret(name, value string) {
	if err := keyring.Set(secretService, name, value); err == nil {
		return
	}
	fmt.Println("  (This computer's credential store is not available. The secret is kept in your user folder.)")
	fallbackMu.Lock()
	defer fallbackMu.Unlock()
	m := readFallback()
	m[name] = value
	_ = writeJSON(fallbackPath(), m, true)
}

func getSecret(name string) string {
	if v, err := keyring.Get(secretService, name); err == nil && v != "" {
		return v
	}
	if v := legacySecret(name); v != "" {
		_ = keyring.Set(secretService, name, v) // so it is found directly next time
		return v
	}
	fallbackMu.Lock()
	defer fallbackMu.Unlock()
	return readFallback()[name]
}

func deleteSecret(name string) {
	_ = keyring.Delete(secretService, name)
	deleteLegacySecret(name)
	fallbackMu.Lock()
	defer fallbackMu.Unlock()
	m := readFallback()
	if _, ok := m[name]; ok {
		delete(m, name)
		_ = writeJSON(fallbackPath(), m, true)
	}
}
