package main

// ApricotError is an error from the Apricot API, with a sentence a non-technical admin can act on.
type ApricotError struct {
	Status int
	Detail string
	Msg    string
	// Every entry of Apricot's error list. Record creates report one entry per field problem.
	Problems []APIProblem
	// Sent tells a create apart: false means Apricot never got the request, so sending it again is safe.
	Sent bool
}

// APIProblem is one entry of Apricot's error list.
type APIProblem struct {
	FieldID int
	Detail  string
	Code    string
}

func (e *ApricotError) Error() string { return e.Msg }

// FileError is a problem with a file or a file location. Code decides what to do (pause the
// upload, reconnect, or record a failure for this file), never the message text:
//   - unreachable: a location does not reply. Pause and try again later.
//   - missing_secret: a saved file server or its password is missing. Pause.
//   - auth / host_key_changed / not_found / too_large / certificate: about this file or these settings.
type FileError struct {
	Msg  string
	Code string
}

func (e *FileError) Error() string { return e.Msg }

func fileErr(msg string, code ...string) *FileError {
	c := "other"
	if len(code) > 0 {
		c = code[0]
	}
	return &FileError{Msg: msg, Code: c}
}

// HTTPError is returned to the page with a specific status.
type HTTPError struct {
	Status int
	Msg    string
}

func (e *HTTPError) Error() string { return e.Msg }

func httpErr(status int, msg string) *HTTPError { return &HTTPError{Status: status, Msg: msg} }
