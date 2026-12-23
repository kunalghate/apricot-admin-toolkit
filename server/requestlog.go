package main

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// The request log: one line per request to Apricot (each retry is its own line), to find out why something
// is slow. Off unless the toolkit starts with APRICOT_TOOLKIT_REQUEST_LOG=1. It writes requests.log in the
// data folder. Never the token or any record data: only what was asked (path and query), the answer code,
// its size, how long the answer took to start and to finish, and Apricot's rate-limit and timing headers.
var requestLogOn = os.Getenv("APRICOT_TOOLKIT_REQUEST_LOG") == "1"

var reqLog struct {
	mu sync.Mutex
	f  *os.File
}

var reLogHeader = regexp.MustCompile(`(?i)ratelimit|retry-after|server-timing|x-cache|^age$|x-request-id|x-amzn-requestid`)

func writeRequestLog(line string) {
	reqLog.mu.Lock()
	defer reqLog.mu.Unlock()
	if reqLog.f == nil {
		f, err := os.OpenFile(filepath.Join(dataDir(), "requests.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
		if err != nil {
			return
		}
		reqLog.f = f
	}
	_, _ = reqLog.f.WriteString(line + "\n")
}

// loggedTransport times every request when the log is on.
type loggedTransport struct{ base http.RoundTripper }

func (t loggedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if !requestLogOn {
		return t.base.RoundTrip(req)
	}
	start := time.Now()
	what := req.URL.Path
	if q, err := url.QueryUnescape(req.URL.RawQuery); err == nil && q != "" {
		what += "?" + q
	}
	res, err := t.base.RoundTrip(req)
	if err != nil {
		writeRequestLog(fmt.Sprintf("%s %s %s error %q after %dms", start.Format("15:04:05.000"), req.Method, what, err.Error(), time.Since(start).Milliseconds()))
		return res, err
	}
	var hs []string
	for k, v := range res.Header {
		if reLogHeader.MatchString(k) {
			hs = append(hs, k+"="+strings.Join(v, ","))
		}
	}
	first := time.Since(start)
	res.Body = &loggedBody{ReadCloser: res.Body, done: func(n int64) {
		writeRequestLog(fmt.Sprintf("%s %s %s %d %dB first byte %dms, done %dms %s", start.Format("15:04:05.000"), req.Method, what, res.StatusCode, n, first.Milliseconds(), time.Since(start).Milliseconds(), strings.Join(hs, " ")))
	}}
	return res, nil
}

type loggedBody struct {
	io.ReadCloser
	n    int64
	once sync.Once
	done func(int64)
}

func (b *loggedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	b.n += int64(n)
	return n, err
}

func (b *loggedBody) Close() error {
	err := b.ReadCloser.Close()
	b.once.Do(func() { b.done(b.n) })
	return err
}
