package main

// The local API used by the page. Only reachable from this computer.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// ── One Apricot client per saved connection, shared by page requests and uploads ──

var (
	clientsMu sync.Mutex
	clients   = map[string]*ApricotClient{}
)

func clientFor(connectionID string) (*ApricotClient, error) {
	clientsMu.Lock()
	defer clientsMu.Unlock()
	if c, ok := clients[connectionID]; ok {
		return c, nil
	}
	conn := getConnection(connectionID)
	if conn == nil {
		return nil, httpErr(404, "This connection no longer exists. Add it again on the Connections page.")
	}
	secret := connectionSecret(connectionID)
	if secret == "" {
		return nil, httpErr(400, "The saved secret for this connection is missing. Remove the connection and add it again.")
	}
	c := newApricotClient(connectionID, conn.ClientID, secret)
	clients[connectionID] = c
	return c, nil
}

func forgetClient(connectionID string) {
	clientsMu.Lock()
	delete(clients, connectionID)
	clientsMu.Unlock()
}

// ── Plumbing ──

type handlerFunc func(w http.ResponseWriter, r *http.Request) (any, error)

func writeJSONResponse(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json;charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

type created struct{ v any }

// api wraps every handler with:
//   - a Host check (blocks DNS-rebinding tricks from other websites)
//   - a custom header and Origin check (blocks other websites from calling this API)
//   - friendly JSON errors
func api(h handlerFunc) http.HandlerFunc {
	p := port()
	hosts := map[string]bool{fmt.Sprintf("localhost:%d", p): true, fmt.Sprintf("127.0.0.1:%d", p): true, fmt.Sprintf("[::1]:%d", p): true}
	origins := map[string]bool{}
	for host := range hosts {
		origins["http://"+host] = true
	}
	return func(w http.ResponseWriter, r *http.Request) {
		if !hosts[r.Host] {
			writeJSONResponse(w, 403, map[string]string{"error": "Forbidden host"})
			return
		}
		if r.Header.Get("x-toolkit") != "1" {
			writeJSONResponse(w, 403, map[string]string{"error": "Forbidden"})
			return
		}
		if r.Method != http.MethodGet && !origins[r.Header.Get("Origin")] {
			writeJSONResponse(w, 403, map[string]string{"error": "Forbidden origin"})
			return
		}
		defer func() {
			if rec := recover(); rec != nil {
				fmt.Println("  Internal error:", rec)
				writeJSONResponse(w, 500, map[string]string{"error": "Something went wrong in the toolkit. Please try again."})
			}
		}()
		v, err := h(w, r)
		if err != nil {
			var he *HTTPError
			var fe *FileError
			var ae *ApricotError
			switch {
			case errors.As(err, &he):
				writeJSONResponse(w, he.Status, map[string]string{"error": he.Msg})
			case errors.As(err, &fe):
				writeJSONResponse(w, 400, map[string]string{"error": fe.Msg})
			case errors.As(err, &ae):
				writeJSONResponse(w, 502, map[string]any{"error": ae.Msg, "status": ae.Status})
			default:
				fmt.Println("  Internal error:", err)
				writeJSONResponse(w, 500, map[string]string{"error": "Something went wrong in the toolkit. Please try again."})
			}
			return
		}
		if c, ok := v.(created); ok {
			writeJSONResponse(w, 201, c.v)
			return
		}
		writeJSONResponse(w, 200, v)
	}
}

func decodeBody(r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(nil, r.Body, 64<<20)
	dec := json.NewDecoder(r.Body)
	dec.UseNumber()
	if err := dec.Decode(v); err != nil && err != io.EOF {
		return httpErr(400, "The request isn't valid.")
	}
	return nil
}

func pathInt(r *http.Request, name string) (int, error) {
	n, err := strconv.Atoi(r.PathValue(name))
	if err != nil {
		return 0, httpErr(400, fmt.Sprintf("The request doesn't have the value %q.", name))
	}
	return n, nil
}

// pool runs fn over n items with at most limit running at once.
func pool(n, limit int, fn func(i int)) {
	var wg sync.WaitGroup
	sem := make(chan struct{}, limit)
	for i := 0; i < n; i++ {
		wg.Add(1)
		sem <- struct{}{}
		go func(i int) {
			defer func() { <-sem; wg.Done() }()
			fn(i)
		}(i)
	}
	wg.Wait()
}

// ── Folder scans run in the background, so huge network folders do not time out ──

type scanState struct {
	count     atomic.Int64
	done      atomic.Bool
	mu        sync.Mutex
	err       string
	files     []FileRef
	truncated bool
	at        time.Time
}

var (
	scansMu sync.Mutex
	scans   = map[string]*scanState{}
)

func cleanScans() {
	for range time.Tick(time.Minute) {
		scansMu.Lock()
		for id, s := range scans {
			s.mu.Lock()
			old := time.Since(s.at) > 30*time.Minute
			s.mu.Unlock()
			if old {
				delete(scans, id)
			}
		}
		scansMu.Unlock()
	}
}

func validLocation(raw map[string]any) (FileLocation, error) {
	if raw == nil {
		return FileLocation{}, httpErr(400, "Select the location of the files.")
	}
	switch kind := stringify(raw["kind"]); kind {
	case "computer":
		return FileLocation{Kind: kind, Root: stringify(raw["root"])}, nil
	case "zip":
		return FileLocation{Kind: kind, File: stringify(raw["file"])}, nil
	case "dropped":
		return FileLocation{Kind: kind, StageID: stringify(raw["stageId"])}, nil
	case "server":
		return FileLocation{Kind: kind, ServerID: stringify(raw["serverId"]), Root: stringify(raw["root"])}, nil
	case "web":
		return FileLocation{Kind: kind}, nil
	}
	return FileLocation{}, httpErr(400, "Unknown file location.")
}

var reMatchKey = regexp.MustCompile(`^field_\d+(_first|_last)?$`)

const keySep = "\u001f"

func routes(mux *http.ServeMux) {
	loadRoutes(mux)
	designRoutes(mux)
	penelopeRoutes(mux)
	penelopeRecordRoutes(mux)
	mux.HandleFunc("GET /api/app", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		platform := runtime.GOOS
		if platform == "windows" {
			platform = "win32"
		}
		return map[string]any{"name": appName, "version": appVersion(), "platform": platform, "sharefile": sharefileEnabled()}, nil
	}))

	// ── Apricot connections ──

	mux.HandleFunc("GET /api/connections", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return listConnections(), nil
	}))

	mux.HandleFunc("POST /api/connections", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		// One Apricot instance holds every organization; a key works on one organization. So a connection
		// is an organization: its name (the user's, since the API doesn't give it) and the key.
		var body struct{ Name, ClientID, ClientSecret string }
		var raw map[string]any
		if err := decodeBody(r, &raw); err != nil {
			return nil, err
		}
		body.Name = strings.TrimSpace(stringify(raw["name"]))
		body.ClientID, body.ClientSecret = strings.TrimSpace(stringify(raw["clientId"])), strings.TrimSpace(stringify(raw["clientSecret"]))
		if body.Name == "" {
			return nil, httpErr(400, "Enter the organization's name.")
		}
		if body.ClientID == "" || body.ClientSecret == "" {
			return nil, httpErr(400, "Enter both the Client ID and the Client Secret.")
		}
		// Prove the credentials work before saving anything.
		if _, _, err := fetchToken(body.ClientID, body.ClientSecret); err != nil {
			return nil, err
		}
		probe := newApricotClient("probe-"+newID(), body.ClientID, body.ClientSecret)
		orgID, label, _ := probe.userInfo()
		conn, err := addConnection(body.Name, body.ClientID, body.ClientSecret, orgID, label)
		if err != nil {
			return nil, err
		}
		return created{conn}, nil
	}))

	mux.HandleFunc("DELETE /api/connections/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		id := r.PathValue("id")
		forgetClient(id)
		if err := removeConnection(id); err != nil {
			return nil, err
		}
		return map[string]bool{"ok": true}, nil
	}))

	mux.HandleFunc("GET /api/c/{cid}/check", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		if _, err := c.token(true); err != nil {
			return nil, err
		}
		orgID, label, err := c.userInfo()
		if err != nil {
			return nil, err
		}
		setConnectionOrg(r.PathValue("cid"), orgID, label)
		return map[string]any{"ok": true, "orgId": orgID, "label": label}, nil
	}))

	mux.HandleFunc("GET /api/c/{cid}/forms", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		return c.forms()
	}))

	mux.HandleFunc("GET /api/c/{cid}/forms/{fid}/fields", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		fid, err := pathInt(r, "fid")
		if err != nil {
			return nil, err
		}
		return c.fields(fid)
	}))

	// Find which record each identifier (or composite of identifiers) belongs to.
	mux.HandleFunc("POST /api/c/{cid}/match", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		var body struct {
			FormID       json.Number   `json:"formId"`
			FileFieldIDs []json.Number `json:"fileFieldIds"`
			MatchBy      MatchBy       `json:"matchBy"`
			Keys         [][]any       `json:"keys"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		formID := toInt(body.FormID)
		var fileFieldIDs []int
		for _, f := range body.FileFieldIDs {
			if id := toInt(f); id != 0 {
				fileFieldIDs = append(fileFieldIDs, id)
			}
		}
		fields, err := c.fields(formID)
		if err != nil {
			return nil, err
		}
		seen := map[string]bool{}
		var tuples [][]string
		for _, t := range body.Keys {
			vals := make([]string, 0, len(t))
			ok := len(t) > 0
			for _, v := range t {
				s := strings.TrimSpace(stringify(v))
				if s == "" {
					ok = false
				}
				vals = append(vals, s)
			}
			key := strings.Join(vals, keySep)
			if ok && !seen[key] {
				seen[key] = true
				tuples = append(tuples, vals)
			}
		}
		if len(tuples) > 500 {
			return nil, httpErr(400, "Send at most 500 lookups at a time.")
		}
		mb := body.MatchBy
		if mb.Kind == "fields" {
			bad := len(mb.Keys) == 0
			for _, k := range mb.Keys {
				if !reMatchKey.MatchString(k.Key) {
					bad = true
				}
			}
			if bad {
				return nil, httpErr(400, "Select the fields that identify the records.")
			}
		}
		results := make([]MatchResult, len(tuples))
		pool(len(tuples), 8, func(i int) {
			values := tuples[i]
			key := strings.Join(values, keySep)
			res := func() MatchResult {
				if mb.Kind == "record_id" {
					id, err := strconv.Atoi(values[0])
					if err != nil {
						return MatchResult{Key: key, Status: "not_found"}
					}
					rec, err := c.getRecord(id)
					if err != nil {
						return MatchResult{Key: key, Status: "error", Message: err.Error()}
					}
					if rec == nil || toInt(rec.Attributes["form_id"]) != formID {
						return MatchResult{Key: key, Status: "not_found"}
					}
					m := c.describe(fields, *rec, fileFieldIDs)
					return MatchResult{Key: key, Status: "found", Record: &m}
				}
				criteria := make([]criterion, len(mb.Keys))
				for k, mk := range mb.Keys {
					v := ""
					if k < len(values) {
						v = values[k]
					}
					criteria[k] = criterion{key: mk.Key, value: v, kind: mk.Kind}
				}
				found, err := c.findByFields(formID, criteria)
				if err != nil {
					return MatchResult{Key: key, Status: "error", Message: err.Error()}
				}
				if len(found) == 0 {
					return MatchResult{Key: key, Status: "not_found"}
				}
				if len(found) > 10 {
					found = found[:10]
				}
				// The list endpoint leaves out attachment fields, so read each match on its own.
				matches := make([]RecordMatch, len(found))
				for k, f := range found {
					rec := f
					if full, err := c.getRecord(f.ID); err == nil && full != nil {
						rec = *full
					}
					matches[k] = c.describe(fields, rec, fileFieldIDs)
				}
				if len(matches) == 1 {
					return MatchResult{Key: key, Status: "found", Record: &matches[0]}
				}
				return MatchResult{Key: key, Status: "multiple", Records: matches}
			}()
			results[i] = res
		})
		return results, nil
	}))

	// One record, for matching by hand.
	mux.HandleFunc("GET /api/c/{cid}/records/{rid}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		c, err := clientFor(r.PathValue("cid"))
		if err != nil {
			return nil, err
		}
		rid, err := pathInt(r, "rid")
		if err != nil {
			return nil, err
		}
		formID, _ := strconv.Atoi(r.URL.Query().Get("formId"))
		var fileFieldIDs []int
		for _, s := range strings.Split(r.URL.Query().Get("fileFieldIds"), ",") {
			if id, err := strconv.Atoi(s); err == nil && id != 0 {
				fileFieldIDs = append(fileFieldIDs, id)
			}
		}
		rec, err := c.getRecord(rid)
		if err != nil {
			return nil, err
		}
		if rec == nil {
			return nil, httpErr(404, "There's no record with this record ID, or this Apricot user can't see it.")
		}
		if toInt(rec.Attributes["form_id"]) != formID {
			return nil, httpErr(400, "This record is on a different form.")
		}
		fields, err := c.fields(formID)
		if err != nil {
			return nil, err
		}
		return c.describe(fields, *rec, fileFieldIDs), nil
	}))

	// ── Files: this computer ──

	mux.HandleFunc("GET /api/files/places", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return places(), nil
	}))

	mux.HandleFunc("POST /api/files/browse", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body map[string]any
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		if sid := stringify(body["serverId"]); sid != "" {
			return browseServer(sid, stringify(body["dir"]))
		}
		return browseComputer(stringify(body["dir"]))
	}))

	// Start listing every file in a location. Poll GET /api/files/scan/{id} for progress.
	mux.HandleFunc("POST /api/files/scan", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			Location map[string]any `json:"location"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		loc, err := validLocation(body.Location)
		if err != nil {
			return nil, err
		}
		id := newID()
		s := &scanState{at: time.Now()}
		scansMu.Lock()
		scans[id] = s
		scansMu.Unlock()
		go func() {
			files, truncated, err := scanLocation(loc, func(n int) { s.count.Store(int64(n)) })
			s.mu.Lock()
			if err != nil {
				var fe *FileError
				if errors.As(err, &fe) {
					s.err = fe.Msg
				} else {
					s.err = fmt.Sprintf("Couldn't list the files (%v).", err)
				}
			} else {
				s.files, s.truncated = files, truncated
				s.count.Store(int64(len(files)))
			}
			s.at = time.Now()
			s.mu.Unlock()
			s.done.Store(true)
		}()
		return map[string]string{"id": id}, nil
	}))

	mux.HandleFunc("GET /api/files/scan/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		id := r.PathValue("id")
		scansMu.Lock()
		s, ok := scans[id]
		scansMu.Unlock()
		if !ok {
			return nil, httpErr(404, "That file list has expired. Select the folder again.")
		}
		if !s.done.Load() {
			return map[string]any{"done": false, "count": s.count.Load()}, nil
		}
		scansMu.Lock()
		delete(scans, id)
		scansMu.Unlock()
		s.mu.Lock()
		defer s.mu.Unlock()
		out := map[string]any{"done": true, "count": s.count.Load()}
		if s.err != "" {
			out["error"] = s.err
		} else {
			out["files"] = s.files
			out["truncated"] = s.truncated
		}
		return out, nil
	}))

	// Which of these full paths exist on this computer, and their sizes.
	mux.HandleFunc("POST /api/files/stat", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			Paths []any `json:"paths"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		if body.Paths == nil || len(body.Paths) > 5000 {
			return nil, httpErr(400, "Send a maximum of 5,000 paths at one time.")
		}
		paths := make([]string, len(body.Paths))
		for i, p := range body.Paths {
			paths[i] = stringify(p)
		}
		return statPaths(paths), nil
	}))

	// Copy one dragged-in file into the toolkit's folder, so an upload does not depend on the page.
	mux.HandleFunc("POST /api/files/stage/{stageId}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		r.Body = http.MaxBytesReader(w, r.Body, 64<<20)
		if err := r.ParseMultipartForm(16 << 20); err != nil {
			return nil, httpErr(400, "The request doesn't have a file.")
		}
		file, _, err := r.FormFile("file")
		if err != nil {
			return nil, httpErr(400, "The request doesn't have a file.")
		}
		defer file.Close()
		if err := stageFile(r.PathValue("stageId"), r.FormValue("path"), file); err != nil {
			return nil, err
		}
		return map[string]bool{"ok": true}, nil
	}))

	// ── Files: SFTP / FTP servers ──

	mux.HandleFunc("GET /api/servers", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return listServers(), nil
	}))

	type serverBody struct {
		Name        string            `json:"name"`
		Settings    map[string]any    `json:"settings"`
		Credentials ServerCredentials `json:"credentials"`
		HostKey     *string           `json:"hostKey"`
	}

	mux.HandleFunc("POST /api/servers", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body serverBody
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		s, err := normalizeSettings(body.Settings)
		if err != nil {
			return nil, err
		}
		name := strings.TrimSpace(body.Name)
		if name == "" {
			name = s.Host
		}
		server, err := addServer(name, s, body.Credentials, body.HostKey)
		if err != nil {
			return nil, err
		}
		return created{server}, nil
	}))

	mux.HandleFunc("POST /api/servers/test", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body serverBody
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		s, err := normalizeSettings(body.Settings)
		if err != nil {
			return nil, err
		}
		hostKey, home, err := testServer(s, body.Credentials)
		if err != nil {
			return nil, err
		}
		return map[string]any{"hostKey": hostKey, "home": home}, nil
	}))

	mux.HandleFunc("DELETE /api/servers/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		if err := removeServer(r.PathValue("id")); err != nil {
			return nil, err
		}
		return map[string]bool{"ok": true}, nil
	}))

	// ── Uploads ──

	jobOr404 := func(r *http.Request) (*job, error) {
		j := getJob(r.PathValue("id"))
		if j == nil {
			return nil, httpErr(404, "This upload no longer exists.")
		}
		return j, nil
	}

	// ── Download files from records ──

	// Check: list the records and work out where each file goes. Poll GET /api/downloads/{id}.
	mux.HandleFunc("POST /api/c/{cid}/downloads", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body DownloadRequest
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		if body.Destination.Kind == "server" && getServer(body.Destination.ServerID) == nil {
			return nil, httpErr(400, "This file server is no longer saved. Add it again.")
		}
		id, err := startDownloadCheck(r.PathValue("cid"), body)
		if err != nil {
			return nil, err
		}
		return map[string]string{"id": id}, nil
	}))

	mux.HandleFunc("GET /api/downloads/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		ch, err := downloadCheck(r.PathValue("id"))
		if err != nil {
			return nil, err
		}
		ch.mu.Lock()
		defer ch.mu.Unlock()
		return ch.plan, nil
	}))

	// Start: the checked plan becomes a job. limit > 0 downloads only that many (the test).
	mux.HandleFunc("POST /api/downloads/{id}/start", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		ch, err := downloadCheck(r.PathValue("id"))
		if err != nil {
			return nil, err
		}
		var body struct {
			Limit json.Number `json:"limit"`
			Types []string    `json:"types"` // the kinds of files to download; left out: all
		}
		_ = decodeBody(r, &body)
		s, err := ch.startJob(toInt(body.Limit), body.Types)
		if err != nil {
			return nil, err
		}
		return created{s}, nil
	}))

	// Show a download job's folder in Finder or File Explorer.
	mux.HandleFunc("POST /api/runs/{id}/open-folder", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		j.mu.Lock()
		loc, kind := j.spec.Location, j.spec.Kind
		j.mu.Unlock()
		if kind != "download" || loc.Kind != "computer" {
			return nil, httpErr(400, "Only a folder on this computer can be opened.")
		}
		if err := openFolder(loc.Root); err != nil {
			return nil, err
		}
		return map[string]bool{"ok": true}, nil
	}))

	mux.HandleFunc("GET /api/runs", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		return listJobs(), nil
	}))

	mux.HandleFunc("POST /api/runs", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		var body struct {
			JobSpec
			RawLocation  map[string]any   `json:"location"`
			RawLocations []map[string]any `json:"locations"`
		}
		if err := decodeBody(r, &body); err != nil {
			return nil, err
		}
		spec := body.JobSpec
		if len(spec.Items) > 100_000 {
			return nil, httpErr(400, "An upload can have a maximum of 100,000 files.")
		}
		loc, err := validLocation(body.RawLocation)
		if err != nil {
			return nil, err
		}
		spec.Location = loc
		spec.Locations = nil
		for _, raw := range body.RawLocations {
			l, err := validLocation(raw)
			if err != nil {
				return nil, err
			}
			spec.Locations = append(spec.Locations, l)
		}
		if len(spec.LocationLabels) != len(spec.Locations) {
			spec.LocationLabels = nil
		}
		if len(spec.Attach) > 64<<10 || (len(spec.Attach) > 0 && !json.Valid(spec.Attach)) {
			spec.Attach = nil // only kept for starting another job; never worth refusing the upload over
		}
		if spec.Locations != nil {
			for _, it := range spec.Items {
				if it.Loc != nil && (*it.Loc < 0 || *it.Loc >= len(spec.Locations)) {
					return nil, httpErr(400, "A file points to an unknown location.")
				}
			}
		}
		s, err := createJob(spec)
		if err != nil {
			return nil, err
		}
		return created{s}, nil
	}))

	mux.HandleFunc("GET /api/runs/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		return j.summary(), nil
	}))

	mux.HandleFunc("GET /api/runs/{id}/setup", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		return j.setup(), nil
	}))

	mux.HandleFunc("DELETE /api/runs/{id}", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		if err := deleteJob(r.PathValue("id")); err != nil {
			return nil, err
		}
		return map[string]bool{"ok": true}, nil
	}))

	mux.HandleFunc("GET /api/runs/{id}/items", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		q := r.URL.Query()
		filter := q.Get("filter")
		if filter == "" {
			filter = "all"
		}
		offset, _ := strconv.Atoi(q.Get("offset"))
		if offset < 0 {
			offset = 0
		}
		limit, _ := strconv.Atoi(q.Get("limit"))
		if limit <= 0 {
			limit = 100
		}
		if limit > 100_000 {
			limit = 100_000
		}
		total, items := j.itemsQuery(itemQuery{filter: filter, offset: offset, limit: limit, sort: q.Get("sort"), dir: q.Get("dir"), q: q.Get("q")})
		return map[string]any{"total": total, "items": items}, nil
	}))

	mux.HandleFunc("POST /api/runs/{id}/start", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		var body struct {
			Limit json.Number `json:"limit"`
		}
		_ = decodeBody(r, &body)
		j.start(toInt(body.Limit))
		return j.summary(), nil
	}))

	mux.HandleFunc("POST /api/runs/{id}/pause", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		j.pause("user", "")
		return j.summary(), nil
	}))

	mux.HandleFunc("POST /api/runs/{id}/retry", api(func(w http.ResponseWriter, r *http.Request) (any, error) {
		j, err := jobOr404(r)
		if err != nil {
			return nil, err
		}
		j.retryProblems()
		return j.summary(), nil
	}))
}
