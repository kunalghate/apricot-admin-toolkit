package main

// Saving files: this computer, or a file server (SFTP, FTP or ShareFile). Used by download jobs. Every write goes to
// "<name>.part" first and is renamed when complete, so a half-written file never has the real name.

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/jlaffaye/ftp"
)

// destination is where a download job saves files. Paths are absolute: native on this computer,
// "/"-separated on a file server.
type destination interface {
	join(elem ...string) string
	dir(p string) string
	mkdirAll(dir string) error
	writeFile(p string, r io.Reader) (int64, error)
	rename(from, to string) error
	// size returns the size of a file, and false when there's no file at p.
	size(p string) (int64, bool, error)
	remove(p string) error
	setTime(p string, t time.Time) error
}

// destinationFor opens the destination of a download job.
func destinationFor(loc FileLocation) (destination, error) {
	switch loc.Kind {
	case "computer":
		return localDest{}, nil
	case "server":
		return serverDest{serverID: loc.ServerID}, nil
	}
	return nil, fileErr("The toolkit can only save files in a folder on this computer or on a file server.")
}

// ── This computer ──

type localDest struct{}

func (localDest) join(elem ...string) string { return filepath.Join(elem...) }
func (localDest) dir(p string) string        { return filepath.Dir(p) }
func (localDest) mkdirAll(dir string) error  { return os.MkdirAll(dir, 0o755) }
func (localDest) writeFile(p string, r io.Reader) (int64, error) {
	f, err := os.Create(p)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(f, r)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return n, err
}
func (localDest) rename(from, to string) error { return os.Rename(from, to) }
func (localDest) size(p string) (int64, bool, error) {
	st, err := os.Stat(p)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	return st.Size(), true, nil
}
func (localDest) remove(p string) error               { return os.Remove(p) }
func (localDest) setTime(p string, t time.Time) error { return os.Chtimes(p, t, t) }

// ── File servers ──

type serverDest struct{ serverID string }

func (serverDest) join(elem ...string) string { return path.Join(elem...) }
func (serverDest) dir(p string) string        { return path.Dir(p) }

// writer is what a file server connection can do to save files.
type writer interface {
	mkdirAll(dir string) error
	writeFile(p string, r io.Reader) (int64, error)
	rename(from, to string) error
	size(p string) (int64, bool, error)
	remove(p string) error
	setTime(p string, t time.Time) error
}

func (d serverDest) with(fn func(w writer) error) error {
	_, err := withRemote(d.serverID, func(r remote) (struct{}, error) {
		w, ok := r.(writer)
		if !ok {
			return struct{}{}, fileErr("The toolkit can't save files on this kind of file server.")
		}
		return struct{}{}, fn(w)
	})
	return err
}
func (d serverDest) mkdirAll(dir string) error {
	return d.with(func(w writer) error { return w.mkdirAll(dir) })
}

// writeFile isn't tried again on a new connection by withRemote's caller: a reader can be read once.
func (d serverDest) writeFile(p string, r io.Reader) (int64, error) {
	var n int64
	err := d.with(func(w writer) error {
		var err error
		n, err = w.writeFile(p, r)
		return err
	})
	return n, err
}
func (d serverDest) rename(from, to string) error {
	return d.with(func(w writer) error { return w.rename(from, to) })
}
func (d serverDest) size(p string) (int64, bool, error) {
	var n int64
	var ok bool
	err := d.with(func(w writer) error {
		var err error
		n, ok, err = w.size(p)
		return err
	})
	return n, ok, err
}
func (d serverDest) remove(p string) error {
	return d.with(func(w writer) error { return w.remove(p) })
}
func (d serverDest) setTime(p string, t time.Time) error {
	return d.with(func(w writer) error { return w.setTime(p, t) })
}

// canWrite asks the server's own check, when it has one; handled is false when it hasn't.
func (d serverDest) canWrite(dir string) (handled bool, err error) {
	err = d.with(func(w writer) error {
		if wc, ok := w.(writeChecker); ok {
			handled = true
			return wc.canWrite(dir)
		}
		return nil
	})
	if err != nil && !handled {
		return false, nil // the test file shows the problem with the usual message
	}
	return handled, err
}

// SFTP

func (r *sftpRemote) mkdirAll(dir string) error { return r.client.MkdirAll(dir) }
func (r *sftpRemote) writeFile(p string, src io.Reader) (int64, error) {
	f, err := r.client.Create(p)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(f, src)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return n, err
}
func (r *sftpRemote) rename(from, to string) error {
	// Replace a file of the same name in one step where the server allows it.
	if err := r.client.PosixRename(from, to); err == nil {
		return nil
	}
	_ = r.client.Remove(to)
	return r.client.Rename(from, to)
}
func (r *sftpRemote) size(p string) (int64, bool, error) {
	st, err := r.client.Stat(p)
	if errors.Is(err, fs.ErrNotExist) { // the client turns "no such file" into fs.ErrNotExist
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	return st.Size(), true, nil
}
func (r *sftpRemote) remove(p string) error               { return r.client.Remove(p) }
func (r *sftpRemote) setTime(p string, t time.Time) error { return r.client.Chtimes(p, t, t) }

// FTP

func (r *ftpRemote) mkdirAll(dir string) error {
	_, err := useFTP(r, func(c *ftp.ServerConn) (struct{}, error) {
		parts := strings.Split(strings.Trim(dir, "/"), "/")
		cur := ""
		if strings.HasPrefix(dir, "/") {
			cur = "/"
		}
		for _, p := range parts {
			if p == "" {
				continue
			}
			cur = path.Join(cur, p)
			if err := c.MakeDir(cur); err != nil {
				// Already there is fine; anything else shows up when the file is written.
				continue
			}
		}
		return struct{}{}, nil
	})
	return err
}
func (r *ftpRemote) writeFile(p string, src io.Reader) (int64, error) {
	cr := &countingReader{r: src}
	_, err := useFTP(r, func(c *ftp.ServerConn) (struct{}, error) { return struct{}{}, c.Stor(p, cr) })
	return cr.n, err
}
func (r *ftpRemote) rename(from, to string) error {
	_, err := useFTP(r, func(c *ftp.ServerConn) (struct{}, error) {
		_ = c.Delete(to)
		return struct{}{}, c.Rename(from, to)
	})
	return err
}
func (r *ftpRemote) size(p string) (int64, bool, error) {
	var ok bool
	n, err := useFTP(r, func(c *ftp.ServerConn) (int64, error) {
		n, err := c.FileSize(p)
		if err != nil {
			return 0, nil // no such file (FTP has no clear "not found" code)
		}
		ok = true
		return n, nil
	})
	return n, ok, err
}
func (r *ftpRemote) remove(p string) error {
	_, err := useFTP(r, func(c *ftp.ServerConn) (struct{}, error) { return struct{}{}, c.Delete(p) })
	return err
}
func (r *ftpRemote) setTime(p string, t time.Time) error {
	_, err := useFTP(r, func(c *ftp.ServerConn) (struct{}, error) {
		_ = c.SetTime(p, t) // optional on FTP servers (MFMT); a missing date isn't worth failing over
		return struct{}{}, nil
	})
	return err
}

type countingReader struct {
	r io.Reader
	n int64
}

func (c *countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n += int64(n)
	return n, err
}

// writeChecker is a place that checks a folder its own way instead of taking a test file (ShareFile).
type writeChecker interface {
	canWrite(dir string) error
}

// checkWritable writes a small file in dir and removes it, so a missing permission shows before the job.
func checkWritable(d destination, dir string) error {
	if sd, ok := d.(serverDest); ok {
		handled, err := sd.canWrite(dir)
		if handled {
			return err
		}
	}
	p := d.join(dir, fmt.Sprintf(".apricot-toolkit-test-%s", newID()[:8]))
	if _, err := d.writeFile(p, strings.NewReader("test")); err != nil {
		return fileErr(fmt.Sprintf("The toolkit can't save files in this folder (%v). Select another folder.", plainErr(err)))
	}
	_ = d.remove(p)
	return nil
}

// plainErr shortens an error for a message: the last part, without the Go wrapping.
func plainErr(err error) string {
	var fe *FileError
	if errors.As(err, &fe) {
		return strings.TrimSuffix(fe.Msg, ".")
	}
	var pe *fs.PathError
	if errors.As(err, &pe) {
		return pe.Err.Error()
	}
	return err.Error()
}
