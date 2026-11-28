package main

// Saved Apricot connections and file servers. Names and settings live in JSON files in the
// user's data folder (the same files the earlier version wrote). Secrets go to the OS
// credential store (secrets.go), never into these files.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

var storeMu sync.Mutex

type storedConnection struct {
	Connection
	ClientID string `json:"clientId"`
}

type connectionsFile struct {
	Connections []storedConnection `json:"connections"`
	// Only written by older versions, when the OS credential store was unavailable.
	FallbackSecrets map[string]string `json:"fallbackSecrets,omitempty"`
}

func connectionsPath() string { return filepath.Join(dataDir(), "connections.json") }

func loadConnections() connectionsFile {
	var f connectionsFile
	if b, err := os.ReadFile(connectionsPath()); err == nil {
		_ = json.Unmarshal(b, &f)
	}
	if f.Connections == nil {
		f.Connections = []storedConnection{}
	}
	return f
}

func writeJSON(path string, v any, private bool) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	mode := os.FileMode(0o644)
	if private {
		mode = 0o600
	}
	if err := os.WriteFile(tmp, b, mode); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func listConnections() []Connection {
	storeMu.Lock()
	defer storeMu.Unlock()
	out := []Connection{}
	for _, c := range loadConnections().Connections {
		out = append(out, c.Connection)
	}
	return out
}

func getConnection(id string) *storedConnection {
	storeMu.Lock()
	defer storeMu.Unlock()
	for _, c := range loadConnections().Connections {
		if c.ID == id {
			c := c
			return &c
		}
	}
	return nil
}

func connectionSecret(id string) string {
	if s := getSecret(id); s != "" {
		return s
	}
	storeMu.Lock()
	defer storeMu.Unlock()
	return loadConnections().FallbackSecrets[id]
}

func newID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	h := hex.EncodeToString(b)
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:32]
}

func nowISO() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }

func addConnection(name, environment, clientID, clientSecret string, orgID, userLabel *string) (Connection, error) {
	hint := clientID
	if len(hint) > 4 {
		hint = hint[len(hint)-4:]
	}
	conn := storedConnection{
		Connection: Connection{ID: newID(), Name: name, Environment: environment, OrgID: orgID, UserLabel: userLabel, ClientIDHint: hint, CreatedAt: nowISO()},
		ClientID:   clientID,
	}
	setSecret(conn.ID, clientSecret)
	storeMu.Lock()
	defer storeMu.Unlock()
	f := loadConnections()
	f.Connections = append(f.Connections, conn)
	return conn.Connection, writeJSON(connectionsPath(), f, true)
}

func removeConnection(id string) error {
	deleteSecret(id)
	storeMu.Lock()
	defer storeMu.Unlock()
	f := loadConnections()
	kept := []storedConnection{}
	for _, c := range f.Connections {
		if c.ID != id {
			kept = append(kept, c)
		}
	}
	f.Connections = kept
	delete(f.FallbackSecrets, id)
	return writeJSON(connectionsPath(), f, true)
}

// ── File servers ──

func serversPath() string { return filepath.Join(dataDir(), "file-servers.json") }

func listServers() []FileServer {
	storeMu.Lock()
	defer storeMu.Unlock()
	var list []FileServer
	if b, err := os.ReadFile(serversPath()); err == nil {
		_ = json.Unmarshal(b, &list)
	}
	if list == nil {
		list = []FileServer{}
	}
	return list
}

func getServer(id string) *FileServer {
	for _, s := range listServers() {
		if s.ID == id {
			s := s
			return &s
		}
	}
	return nil
}

func saveServers(list []FileServer) error {
	storeMu.Lock()
	defer storeMu.Unlock()
	return writeJSON(serversPath(), list, false)
}
