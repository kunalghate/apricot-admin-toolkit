package main

// Zip files (read without unpacking thousands of files first) and web links in spreadsheets.

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"
	"sync"
	"time"
)

type openZip struct {
	r        *zip.ReadCloser
	entries  map[string]*zip.File
	lastUsed time.Time
	mu       sync.Mutex
}

var (
	zipMu   sync.Mutex
	zipOpen = map[string]*openZip{}
)

func openZipFile(file string) (*openZip, error) {
	zipMu.Lock()
	defer zipMu.Unlock()
	if z, ok := zipOpen[file]; ok {
		z.lastUsed = time.Now()
		return z, nil
	}
	r, err := zip.OpenReader(file)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, fileErr("This zip file is no longer there.", "not_found")
		}
		return nil, fileErr("This zip file cannot be opened. It may be damaged, or it may not be a zip file.")
	}
	z := &openZip{r: r, entries: map[string]*zip.File{}, lastUsed: time.Now()}
	for _, f := range r.File {
		name := f.Name
		// Skip folders, Mac metadata and Office lock files.
		if strings.HasSuffix(name, "/") || strings.HasPrefix(name, "__MACOSX/") || isJunkName(path.Base(name)) {
			continue
		}
		z.entries[name] = f
	}
	zipOpen[file] = z
	return z, nil
}

func scanZip(file string) ([]FileRef, bool, error) {
	z, err := openZipFile(file)
	if err != nil {
		return nil, false, err
	}
	files := []FileRef{}
	for _, f := range z.r.File {
		if _, ok := z.entries[f.Name]; !ok {
			continue
		}
		if len(files) >= maxScanFiles {
			return files, true, nil
		}
		files = append(files, FileRef{Path: f.Name, Name: path.Base(f.Name), Size: ptr(int64(f.UncompressedSize64))})
	}
	return files, false, nil
}

func readZip(file, name string) ([]byte, error) {
	z, err := openZipFile(file)
	if err != nil {
		return nil, err
	}
	f, ok := z.entries[name]
	if !ok {
		return nil, fileErr("This file is not in the zip file.", "not_found")
	}
	if f.UncompressedSize64 > maxUploadBytes {
		return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
	}
	z.mu.Lock()
	defer z.mu.Unlock()
	rc, err := f.Open()
	if err != nil {
		return nil, fileErr("Cannot read this file from the zip. The zip may be damaged or password-protected.")
	}
	defer rc.Close()
	b, err := io.ReadAll(io.LimitReader(rc, maxUploadBytes+1))
	if err != nil {
		return nil, fileErr("Cannot read this file from the zip. The zip may be damaged or password-protected.")
	}
	if len(b) > maxUploadBytes {
		return nil, fileErr("This file is larger than the 10 MB limit.", "too_large")
	}
	return b, nil
}

// closeIdleZips closes zips nobody has used for a while, so the file is not held open.
func closeIdleZips() {
	for range time.Tick(time.Minute) {
		zipMu.Lock()
		for file, z := range zipOpen {
			if time.Since(z.lastUsed) > 10*time.Minute {
				_ = z.r.Close()
				delete(zipOpen, file)
			}
		}
		zipMu.Unlock()
	}
}

// ── Web links ──

var reURL = regexp.MustCompile(`(?i)^https?://`)

func isURL(p string) bool { return reURL.MatchString(strings.TrimSpace(p)) }

var webClient = &http.Client{Timeout: 2 * time.Minute}

// webFileName is a sensible file name for a link: from Content-Disposition, else the end of the URL.
func webFileName(u *url.URL, res *http.Response) string {
	if cd := res.Header.Get("Content-Disposition"); cd != "" {
		if _, params, err := mime.ParseMediaType(cd); err == nil {
			if n := strings.TrimSpace(params["filename"]); n != "" {
				return n
			}
		}
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if last, err := url.PathUnescape(parts[len(parts)-1]); err == nil && last != "" {
		return last
	}
	return "download"
}

func readWeb(link string) ([]byte, string, error) {
	u, err := url.Parse(strings.TrimSpace(link))
	if err != nil || u.Host == "" {
		return nil, "", fileErr("This web link is not valid.")
	}
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		b, name, err := func() ([]byte, string, error) {
			res, err := webClient.Get(u.String())
			if err != nil {
				return nil, "", err
			}
			defer res.Body.Close()
			switch {
			case res.StatusCode == 404:
				return nil, "", fileErr("The link says the file does not exist (404).", "not_found")
			case res.StatusCode == 401 || res.StatusCode == 403:
				return nil, "", fileErr("The link needs a sign-in or has expired, so the file could not be downloaded.", "auth")
			case res.StatusCode < 200 || res.StatusCode > 299:
				return nil, "", fmt.Errorf("HTTP %d", res.StatusCode)
			}
			if res.ContentLength > maxUploadBytes {
				return nil, "", fileErr("This file is larger than the 10 MB limit.", "too_large")
			}
			b, err := io.ReadAll(io.LimitReader(res.Body, maxUploadBytes+1))
			if err != nil {
				return nil, "", err
			}
			if len(b) > maxUploadBytes {
				return nil, "", fileErr("This file is larger than the 10 MB limit.", "too_large")
			}
			// A sign-in page instead of the file (common with SharePoint and Drive links).
			ctype := strings.ToLower(res.Header.Get("Content-Type"))
			if strings.Contains(ctype, "text/html") && !strings.HasSuffix(strings.ToLower(u.Path), ".html") && !strings.HasSuffix(strings.ToLower(u.Path), ".htm") {
				return nil, "", fileErr("The link opens a web page instead of a file. It may need a sign-in, or it is not a direct download link.")
			}
			return b, webFileName(u, res), nil
		}()
		if err == nil {
			return b, name, nil
		}
		var fe *FileError
		if errors.As(err, &fe) {
			return nil, "", fe
		}
		lastErr = err
		time.Sleep(time.Second << attempt)
	}
	return nil, "", fileErr(fmt.Sprintf("Could not download the file from the link (%v).", lastErr))
}
