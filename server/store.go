package main

// Saved Apricot connections and file servers, in the toolkit's database (db.go). Secrets go to
// the OS credential store (secrets.go), never into the database.

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"sync"
	"time"
)

var storeMu sync.Mutex

type storedConnection struct {
	Connection
	ClientID string `json:"clientId"`
}

func insertConnection(db execer, c storedConnection) error {
	// environment is a column from versions before 0.8.0 (Sandbox/Production labels); it's no longer used.
	_, err := db.Exec(`INSERT INTO connections (id, name, environment, org_id, user_label, client_id_hint, client_id, created_at)
		VALUES (?, ?, '', ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
		c.ID, c.Name, c.OrgID, c.UserLabel, c.ClientIDHint, c.ClientID, c.CreatedAt)
	return err
}

func loadConnections() []storedConnection {
	out := []storedConnection{}
	rows, err := database().Query("SELECT id, name, org_id, user_label, client_id_hint, client_id, created_at FROM connections ORDER BY created_at")
	if err != nil {
		fmt.Println("  Saved connections can't be read:", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var c storedConnection
		var org, label sql.NullString
		if rows.Scan(&c.ID, &c.Name, &org, &label, &c.ClientIDHint, &c.ClientID, &c.CreatedAt) == nil {
			if org.Valid {
				c.OrgID = ptr(org.String)
			}
			if label.Valid {
				c.UserLabel = ptr(label.String)
			}
			out = append(out, c)
		}
	}
	return out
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
	out := []Connection{}
	for _, c := range loadConnections() {
		out = append(out, c.Connection)
	}
	return out
}

func getConnection(id string) *storedConnection {
	for _, c := range loadConnections() {
		if c.ID == id {
			c := c
			return &c
		}
	}
	return nil
}

func connectionSecret(id string) string { return getSecret(id) }

func newID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	h := hex.EncodeToString(b)
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:32]
}

func nowISO() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }

func addConnection(name, clientID, clientSecret string, orgID, userLabel *string) (Connection, error) {
	hint := clientID
	if len(hint) > 4 {
		hint = hint[len(hint)-4:]
	}
	conn := storedConnection{
		Connection: Connection{ID: newID(), Name: name, OrgID: orgID, UserLabel: userLabel, ClientIDHint: hint, CreatedAt: nowISO()},
		ClientID:   clientID,
	}
	setSecret(conn.ID, clientSecret)
	return conn.Connection, insertConnection(database(), conn)
}

func removeConnection(id string) error {
	deleteSecret(id)
	_, err := database().Exec("DELETE FROM connections WHERE id = ?", id)
	return err
}

// ── File servers ──

func insertServer(db execer, s FileServer) error {
	_, err := db.Exec(`INSERT INTO file_servers (id, name, protocol, host, port, username, auth, host_key, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, protocol = excluded.protocol,
		host = excluded.host, port = excluded.port, username = excluded.username, auth = excluded.auth, host_key = excluded.host_key`,
		s.ID, s.Name, s.Protocol, s.Host, s.Port, s.Username, s.Auth, s.HostKey, s.CreatedAt)
	return err
}

func listServers() []FileServer {
	list := []FileServer{}
	rows, err := database().Query("SELECT id, name, protocol, host, port, username, auth, host_key, created_at FROM file_servers ORDER BY created_at")
	if err != nil {
		fmt.Println("  Saved file servers can't be read:", err)
		return list
	}
	defer rows.Close()
	for rows.Next() {
		var s FileServer
		var key sql.NullString
		if rows.Scan(&s.ID, &s.Name, &s.Protocol, &s.Host, &s.Port, &s.Username, &s.Auth, &key, &s.CreatedAt) == nil {
			if key.Valid {
				s.HostKey = ptr(key.String)
			}
			list = append(list, s)
		}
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

// saveServers makes the saved list exactly this list.
func saveServers(list []FileServer) error {
	storeMu.Lock()
	defer storeMu.Unlock()
	tx, err := database().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	keep := map[string]bool{}
	for _, s := range list {
		keep[s.ID] = true
		if err := insertServer(tx, s); err != nil {
			return err
		}
	}
	for _, s := range listServersTx(tx) {
		if !keep[s] {
			if _, err := tx.Exec("DELETE FROM file_servers WHERE id = ?", s); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

func listServersTx(tx *sql.Tx) []string {
	var ids []string
	rows, err := tx.Query("SELECT id FROM file_servers")
	if err != nil {
		return nil
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

// setConnectionOrg fills in a connection's organization and user once the API has told us (connections
// added before the toolkit asked for them).
func setConnectionOrg(id string, orgID, userLabel *string) {
	if orgID == nil {
		return
	}
	_, _ = database().Exec("UPDATE connections SET org_id = ?, user_label = COALESCE(?, user_label) WHERE id = ?", *orgID, userLabel, id)
}
