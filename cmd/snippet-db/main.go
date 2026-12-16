package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"syscall"
	"time"

	"snippet-db/internal/api"
	"snippet-db/internal/db"
	"snippet-db/internal/web"
)

const version = "0.1.0"

func main() {
	dbPath := flag.String("db", "./snippets.db", "Path to SQLite database file")
	host := flag.String("host", "127.0.0.1", "Bind address")
	port := flag.Int("port", 8080, "HTTP port")
	readOnly := flag.Bool("read-only", false, "Serve in read-only mode (disables mutations)")
	openBrowser := flag.Bool("open", false, "Open browser automatically on startup")
	showVersion := flag.Bool("version", false, "Print version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Printf("snippet-db %s\n", version)
		return
	}

	store, err := db.Open(*dbPath)
	if err != nil {
		log.Fatalf("failed to open database %q: %v", *dbPath, err)
	}
	defer func() {
		if err := store.Close(); err != nil {
			log.Printf("error closing database: %v", err)
		}
	}()

	webFS, err := web.FS()
	if err != nil {
		log.Fatalf("failed to load embedded web assets: %v", err)
	}

	addr := fmt.Sprintf("%s:%d", *host, *port)
	srv := &http.Server{
		Addr:              addr,
		Handler:           api.NewHandler(store, *dbPath, *readOnly, webFS),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		url := fmt.Sprintf("http://%s", addr)
		log.Printf("Snippet DB %s listening on %s (db=%s, readOnly=%v)", version, url, *dbPath, *readOnly)
		if *openBrowser {
			openURL(url)
		}
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	log.Println("Shutting down...")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("shutdown error: %v", err)
	}
}

func openURL(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("cmd", "/c", "start", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}
