package api

import (
	"io/fs"
	"net/http"
	"strings"

	"snippet-db/internal/db"
)

// Server holds dependencies for the HTTP API and embedded web UI.
type Server struct {
	store    *db.Store
	dbPath   string
	readOnly bool
	webFS    fs.FS
}

// NewHandler constructs the root http.Handler with API routes and SPA static serving.
func NewHandler(store *db.Store, dbPath string, readOnly bool, webFS fs.FS) http.Handler {
	s := &Server{
		store:    store,
		dbPath:   dbPath,
		readOnly: readOnly,
		webFS:    webFS,
	}

	mux := http.NewServeMux()

	// System
	mux.HandleFunc("GET /api/v1/health", s.handleHealth)

	// Folders
	mux.HandleFunc("GET /api/v1/folders", s.handleListFolders)
	mux.HandleFunc("POST /api/v1/folders", s.handleCreateFolder)
	mux.HandleFunc("PATCH /api/v1/folders/{id}", s.handleUpdateFolder)
	mux.HandleFunc("DELETE /api/v1/folders/{id}", s.handleDeleteFolder)

	// Snippets
	mux.HandleFunc("GET /api/v1/snippets", s.handleListSnippets)
	mux.HandleFunc("POST /api/v1/snippets", s.handleCreateSnippet)
	mux.HandleFunc("GET /api/v1/snippets/{id}", s.handleGetSnippet)
	mux.HandleFunc("PATCH /api/v1/snippets/{id}", s.handleUpdateSnippet)
	mux.HandleFunc("DELETE /api/v1/snippets/{id}", s.handleDeleteSnippet)
	mux.HandleFunc("POST /api/v1/snippets/{id}/restore", s.handleRestoreSnippet)

	// Tags
	mux.HandleFunc("GET /api/v1/tags", s.handleListTags)
	mux.HandleFunc("DELETE /api/v1/tags/{id}", s.handleDeleteTag)

	// Export / Import
	mux.HandleFunc("GET /api/v1/export/db", s.handleExportDB)
	mux.HandleFunc("GET /api/v1/export/json", s.handleExportJSON)
	mux.HandleFunc("GET /api/v1/export/zip", s.handleExportZIP)
	mux.HandleFunc("POST /api/v1/import/json", s.handleImportJSON)
	mux.HandleFunc("POST /api/v1/import/masscode", s.handleImportMassCode)

	// Embedded SPA fallback
	if webFS != nil {
		mux.Handle("/", s.spaHandler())
	}

	return s.readOnlyMiddleware(mux)
}

func (s *Server) readOnlyMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.readOnly && strings.HasPrefix(r.URL.Path, "/api/") {
			switch r.Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
			default:
				writeError(w, http.StatusForbidden, "server is running in read-only mode")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) spaHandler() http.Handler {
	fileServer := http.FileServer(http.FS(s.webFS))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		clean := strings.TrimPrefix(r.URL.Path, "/")
		if clean == "" {
			clean = "index.html"
		}
		if f, err := s.webFS.Open(clean); err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}
		// Fallback to index.html for client-side routes.
		if data, err := fs.ReadFile(s.webFS, "index.html"); err == nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(data)
			return
		}
		http.NotFound(w, r)
	})
}
