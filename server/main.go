package main

// Apricot Admin Toolkit: starts the local server and opens the browser.

import (
	"bufio"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"regexp"
	"runtime"
	"strings"
	"time"
)

// The screens, built by Bun into web/dist (see scripts/build.ts) and packed into the program.
//
//go:embed all:web/dist
var webFiles embed.FS

var reHashed = regexp.MustCompile(`-[a-z0-9]{8}\.[a-z0-9]+$`)

func staticHandler() http.Handler {
	dist, _ := fs.Sub(webFiles, "web/dist")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		b, err := fs.ReadFile(dist, name)
		if err != nil {
			http.Error(w, "Not found", http.StatusNotFound)
			return
		}
		if reHashed.MatchString(name) {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeContent(w, r, name, time.Time{}, strings.NewReader(string(b)))
	})
}

func openBrowser(url string) {
	for _, a := range os.Args[1:] {
		if a == "--no-open" {
			return
		}
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start() // The banner shows the address anyway.
}

func alreadyRunning(p int) bool {
	req, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/api/app", p), nil)
	req.Header.Set("x-toolkit", "1")
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	res, err := client.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	var j struct {
		Name string `json:"name"`
	}
	return json.NewDecoder(res.Body).Decode(&j) == nil && j.Name == appName
}

func waitAndExit(code int) {
	// Keep the window open on Windows so people can read the message.
	fmt.Print("\nPress Enter to close this window.")
	_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
	os.Exit(code)
}

func main() {
	p := port()
	url := fmt.Sprintf("http://localhost:%d", p)

	mux := http.NewServeMux()
	routes(mux)
	mux.Handle("/", staticHandler())
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p))
	if err != nil {
		if alreadyRunning(p) {
			fmt.Printf("\n  %s is already open.\n  Opening %s in your web browser.\n\n", appName, url)
			openBrowser(url)
			time.Sleep(1500 * time.Millisecond)
			os.Exit(0)
		}
		fmt.Printf("\n  %s didn't start. Another program is using port %d.\n", appName, p)
		fmt.Println("  Close that program or restart your computer, then start the toolkit again.")
		waitAndExit(1)
	}

	disableQuickEdit()
	database() // opens toolkit.db, and moves the files of older versions into it
	loadJobs()
	cleanDownloadPlans()
	cleanShareFileStaging()
	go cleanSheets()
	go closeIdleZips()
	go closeIdleRemotes()
	go cleanScans()

	// Also listen on the IPv6 loopback: some Windows setups resolve "localhost" to ::1 first.
	if ln6, err := net.Listen("tcp", fmt.Sprintf("[::1]:%d", p)); err == nil {
		go func() { _ = server.Serve(ln6) }()
	}

	line := strings.Repeat("─", 58)
	fmt.Printf(`
  %s
   %s  ·  version %s
  %s

   The toolkit is running and should open in your browser.
   If it doesn't, go to:   %s

   Keep this window open while you work and while uploads run
   (you can minimize it). Close it when you're done.

   Community tool. Not affiliated with or supported by Bonterra.
   Questions or problems: %s
  %s

`, line, appName, appVersion(), line, url, issuesURL, line)
	if version == "dev" {
		fmt.Printf("   (dev mode, data folder: %s)\n\n", dataDir())
	}
	openBrowser(url)
	if err := server.Serve(ln); err != nil {
		fmt.Println("  The toolkit stopped:", err)
		waitAndExit(1)
	}
}
