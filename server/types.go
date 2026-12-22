package main

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

// These types match src/shared/types.ts exactly, so the page and the saved files stay compatible.

type Connection struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	OrgID        *string `json:"orgId"`
	UserLabel    *string `json:"userLabel"`
	ClientIDHint string  `json:"clientIdHint"`
	CreatedAt    string  `json:"createdAt"`
}

type FormSummary struct {
	ID           int    `json:"id"`
	Name         string `json:"name"`
	ParentFormID int    `json:"parentFormId"`
}

type FieldInfo struct {
	ID        int    `json:"id"`
	Label     string `json:"label"`
	TypeID    int    `json:"typeId"`
	Required  bool   `json:"required"`
	Active    bool   `json:"active"`
	Hidden    bool   `json:"hidden"`
	Readonly  bool   `json:"readonly"`
	SectionID *int   `json:"sectionId"`
	Order     int    `json:"order"`
	// Used when creating records.
	DuplicateCheck bool              `json:"duplicateCheck"`
	Secure         bool              `json:"secure"`
	Options        []FieldOption     `json:"options"`
	Props          map[string]string `json:"props"`
	// From fieldKind: what the field takes when records are created or updated, its parts, or why
	// the toolkit can't fill it. Worked out by the server, so the page uses the same rules.
	Kind     string   `json:"kind,omitempty"`
	Parts    []string `json:"parts,omitempty"`
	CantFill string   `json:"cantFill,omitempty"`
}

// FieldOption is one choice of a dropdown, radio, checkbox or multi-select field.
type FieldOption struct {
	ID    int    `json:"id"`
	Value string `json:"value"`
}

type AttachedFile struct {
	Filename string `json:"filename"`
	Size     *int64 `json:"size"`
}

type RecordMatch struct {
	ID    int                      `json:"id"`
	Label string                   `json:"label"`
	Files map[string]*AttachedFile `json:"files"`
}

type MatchResult struct {
	Key     string        `json:"key"`
	Status  string        `json:"status"`
	Record  *RecordMatch  `json:"record,omitempty"`
	Records []RecordMatch `json:"records,omitempty"`
	Message string        `json:"message,omitempty"`
}

type MatchKey struct {
	Key  string `json:"key"`
	Kind string `json:"kind"`
}

type MatchBy struct {
	Kind string     `json:"kind"`
	Keys []MatchKey `json:"keys"`
}

type FileRef struct {
	Path string `json:"path"`
	Name string `json:"name"`
	Size *int64 `json:"size"`
}

type FileServer struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Protocol  string  `json:"protocol"`
	Host      string  `json:"host"`
	Port      int     `json:"port"`
	Username  string  `json:"username"`
	Auth      string  `json:"auth"`
	HostKey   *string `json:"hostKey"`
	CreatedAt string  `json:"createdAt"`
}

// FileLocation is where files come from: computer, zip, dropped, server or web.
type FileLocation struct {
	Kind     string `json:"kind"`
	Root     string `json:"root"`
	File     string `json:"file"`
	StageID  string `json:"stageId"`
	ServerID string `json:"serverId"`
}

// MarshalJSON writes only the fields that belong to the kind, like the TypeScript union.
func (l FileLocation) MarshalJSON() ([]byte, error) {
	m := map[string]string{"kind": l.Kind}
	switch l.Kind {
	case "computer":
		m["root"] = l.Root
	case "zip":
		m["file"] = l.File
	case "dropped":
		m["stageId"] = l.StageID
	case "server":
		m["serverId"] = l.ServerID
		m["root"] = l.Root
	}
	return json.Marshal(m)
}

type BrowseEntry struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Size *int64 `json:"size"`
}

type BrowseResult struct {
	Dir     string        `json:"dir"`
	Parent  *string       `json:"parent"`
	Entries []BrowseEntry `json:"entries"`
}

type Place struct {
	Label string `json:"label"`
	Path  string `json:"path"`
	Kind  string `json:"kind"`
}

type JobItem struct {
	N           int    `json:"n"`
	Path        string `json:"path"`
	Name        string `json:"name"`
	Size        *int64 `json:"size"`
	RecordID    int    `json:"recordId"`
	RecordLabel string `json:"recordLabel"`
	FieldID     int    `json:"fieldId"`
	SheetRow    *int   `json:"sheetRow,omitempty"`
	Loc         *int   `json:"loc,omitempty"`
	// Download jobs: where the file is from. Path is then where it's saved, under the job's folder.
	Dl *DownloadInfo `json:"dl,omitempty"`
}

// DownloadInfo is what a download job's file list says about each file.
type DownloadInfo struct {
	Form        string `json:"form"`
	ParentID    int    `json:"parentId,omitempty"`
	ParentLabel string `json:"parentLabel,omitempty"`
	// Added is when the file was added to Apricot (RFC 3339), if Apricot says.
	Added string `json:"added,omitempty"`
}

type JobField struct {
	ID        int    `json:"id"`
	Label     string `json:"label"`
	ImageOnly bool   `json:"imageOnly"`
}

type JobSpec struct {
	ConnectionID  string         `json:"connectionId"`
	FormID        int            `json:"formId"`
	FormName      string         `json:"formName"`
	Location      FileLocation   `json:"location"`
	LocationLabel string         `json:"locationLabel"`
	Locations     []FileLocation `json:"locations,omitempty"`
	// LocationLabels names each of Locations, for the job's Setup and for starting another job from it.
	LocationLabels  []string   `json:"locationLabels,omitempty"`
	Fields          []JobField `json:"fields"`
	ReplaceExisting bool       `json:"replaceExisting"`
	Items           []JobItem  `json:"items"`
	// Kind is "" for attaching files to existing records, "load" for creating records, "download" for
	// saving files from records.
	Kind string    `json:"kind,omitempty"`
	Load *LoadSpec `json:"load,omitempty"`
	// Download jobs: the choices made, for the job's page.
	Download *DownloadSpec `json:"download,omitempty"`
	// Attach jobs: how files were matched to records (AttachSetup in src/shared/types.ts). The server
	// only keeps it, so another job can start from the same choices.
	Attach json.RawMessage `json:"attach,omitempty"`
}

// LoadSpec is what a record upload needs besides the row values (which are kept encrypted, see vault.go).
type LoadSpec struct {
	// The check the rows came from, and the toolkit's copy of the spreadsheet.
	CheckID   string `json:"checkId"`
	SheetID   string `json:"sheetId"`
	SheetName string `json:"sheetName"`
	Programs  []int  `json:"programs,omitempty"`
	// The file's column names. Mapping refers to columns by position in this list; another file is
	// matched to it by name.
	Columns []string `json:"columns,omitempty"`
	// What the check used, so every row is converted exactly the same way: the mapping, the form's
	// fields as they were then, and the day (for "no future dates").
	Mapping LoadMapping `json:"mapping"`
	Fields  []FieldInfo `json:"fields"`
	Today   string      `json:"today"`
	// File fields: field ID → index in JobSpec.Locations.
	FileLocations map[int]int `json:"fileLocations,omitempty"`
	// KeyFields find a row's record in Apricot again, for example after a create whose answer
	// never arrived. Usually the form's duplicate-check fields.
	KeyFields []MatchKey `json:"keyFields"`
}

type ItemResult struct {
	N       int           `json:"n"`
	Status  string        `json:"status"`
	Message string        `json:"message,omitempty"`
	Code    string        `json:"code,omitempty"`
	File    *AttachedFile `json:"file,omitempty"`
	At      string        `json:"at"`
	// Record uploads: the record that was created, or the one already in Apricot.
	RecordID int `json:"recordId,omitempty"`
}

type JobSummary struct {
	ID             string  `json:"id"`
	CreatedAt      string  `json:"createdAt"`
	StartedAt      *string `json:"startedAt"`
	FinishedAt     *string `json:"finishedAt"`
	State          string  `json:"state"`
	PausedReason   *string `json:"pausedReason"`
	PauseMessage   string  `json:"pauseMessage,omitempty"`
	AutoResumeAt   *string `json:"autoResumeAt"`
	ConnectionID   string  `json:"connectionId"`
	ConnectionName string  `json:"connectionName"`
	// The organization the job works on (Apricot has one instance; a connection is one organization).
	OrgID           string         `json:"orgId"`
	FormID          int            `json:"formId"`
	FormName        string         `json:"formName"`
	LocationLabel   string         `json:"locationLabel"`
	ReplaceExisting bool           `json:"replaceExisting"`
	Total           int            `json:"total"`
	Counts          map[string]int `json:"counts"`
	InProgress      int            `json:"inProgress"`
	PerMinute       *float64       `json:"perMinute"`
	EtaSeconds      *int           `json:"etaSeconds"`
	Kind            string         `json:"kind,omitempty"`
	// Record uploads: "create" or "update".
	Mode string `json:"mode,omitempty"`
	// Download jobs: the choices made.
	Download *DownloadSpec `json:"download,omitempty"`
}

// JobSetup is what a job was set up with, so another job can start from the same choices.
type JobSetup struct {
	Kind            string          `json:"kind"` // "load" or "attach"
	ConnectionID    string          `json:"connectionId"`
	FormID          int             `json:"formId"`
	FormName        string          `json:"formName"`
	ReplaceExisting bool            `json:"replaceExisting"`
	Locations       []SavedLocation `json:"locations"`
	// The names of the fields the job filled, as they were then.
	FieldLabels map[int]string `json:"fieldLabels"`
	// Record jobs.
	Mode           string       `json:"mode,omitempty"`
	Columns        []string     `json:"columns,omitempty"`
	Mapping        *LoadMapping `json:"mapping,omitempty"`
	FileLocations  map[int]int  `json:"fileLocations,omitempty"`
	Programs       []int        `json:"programs,omitempty"`
	SheetID        string       `json:"sheetId,omitempty"`
	SheetName      string       `json:"sheetName,omitempty"`
	SheetAvailable bool         `json:"sheetAvailable,omitempty"`
	// Attach jobs.
	Attach json.RawMessage `json:"attach,omitempty"`
}

type SavedLocation struct {
	Location FileLocation `json:"location"`
	Label    string       `json:"label"`
}

type JobItemView struct {
	JobItem
	Result     *ItemResult `json:"result"`
	FieldLabel string      `json:"fieldLabel"`
}

// ── Helpers for loosely typed JSON from the Apricot API ──

// stringify turns a JSON value into text, like JavaScript's String().
func stringify(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case json.Number:
		return x.String()
	case bool:
		return strconv.FormatBool(x)
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	default:
		return fmt.Sprint(x)
	}
}

// toInt reads a JSON number or numeric string. Anything else is 0.
func toInt(v any) int {
	switch x := v.(type) {
	case json.Number:
		if i, err := x.Int64(); err == nil {
			return int(i)
		}
		if f, err := x.Float64(); err == nil {
			return int(f)
		}
	case float64:
		return int(x)
	case string:
		if i, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
			return i
		}
	case bool:
		if x {
			return 1
		}
	}
	return 0
}

// toInt64 reads a JSON number. ok is false when it is not a number.
func toInt64(v any) (int64, bool) {
	switch x := v.(type) {
	case json.Number:
		if i, err := x.Int64(); err == nil {
			return i, true
		}
		if f, err := x.Float64(); err == nil {
			return int64(f), true
		}
	case float64:
		return int64(x), true
	case string:
		if i, err := strconv.ParseInt(strings.TrimSpace(x), 10, 64); err == nil {
			return i, true
		}
	}
	return 0, false
}

func ptr[T any](v T) *T { return &v }

// DownloadSpec is a download job's choices, kept with the job.
type DownloadSpec struct {
	Records string   `json:"records"` // in words: "All records", "Created 1 Jan 2026 to 31 Jan 2026"
	Layout  string   `json:"layout"`
	Names   bool     `json:"names"`
	Forms   []string `json:"forms"`
	// The job's new folder, in full, and whether it's on this computer (so the page can open it).
	Folder string `json:"folder"`
	Local  bool   `json:"local"`
	// The kinds of files chosen ("PDF", "JPEG images"), when only some of those found were.
	Types []string `json:"types,omitempty"`
}
