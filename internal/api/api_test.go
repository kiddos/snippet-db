package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"snippet-db/internal/api"
	"snippet-db/internal/db"
)

func newTestServer(t *testing.T, readOnly bool) http.Handler {
	t.Helper()
	p := filepath.Join(t.TempDir(), "api_test.db")
	store, err := db.Open(p)
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return api.NewHandler(store, p, readOnly, nil)
}

func TestAPICRUDAndReadOnly(t *testing.T) {
	h := newTestServer(t, false)

	// Health check
	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health expected 200, got %d", rec.Code)
	}

	// Create folder
	req = httptest.NewRequest(http.MethodPost, "/api/v1/folders", bytes.NewBufferString(`{"name":"SQL"}`))
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create folder expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var folder db.Folder
	_ = json.Unmarshal(rec.Body.Bytes(), &folder)

	// Create snippet
	req = httptest.NewRequest(http.MethodPost, "/api/v1/snippets", bytes.NewBufferString(`{
		"folderId":"`+folder.ID+`",
		"title":"Top Queries",
		"tags":["perf"],
		"fragments":[{"label":"top.sql","language":"sql","content":"SELECT 1;"}]
	}`))
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create snippet expected 201, got %d: %s", rec.Code, rec.Body.String())
	}

	// Search snippet
	req = httptest.NewRequest(http.MethodGet, "/api/v1/snippets?q=Top", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("search expected 200, got %d", rec.Code)
	}
	var list []db.Snippet
	_ = json.Unmarshal(rec.Body.Bytes(), &list)
	if len(list) != 1 || list[0].Title != "Top Queries" {
		t.Fatalf("expected 1 snippet, got %+v", list)
	}

	// List & delete tag
	req = httptest.NewRequest(http.MethodGet, "/api/v1/tags", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list tags expected 200, got %d", rec.Code)
	}
	var tags []db.Tag
	_ = json.Unmarshal(rec.Body.Bytes(), &tags)
	if len(tags) != 1 || tags[0].Name != "perf" {
		t.Fatalf("expected 1 tag 'perf', got %+v", tags)
	}

	req = httptest.NewRequest(http.MethodDelete, "/api/v1/tags/"+tags[0].ID, nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete tag expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodGet, "/api/v1/tags", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var afterTags []db.Tag
	_ = json.Unmarshal(rec.Body.Bytes(), &afterTags)
	if len(afterTags) != 0 {
		t.Fatalf("expected 0 tags after delete, got %+v", afterTags)
	}

	// Read-only mode blocks POST
	ro := newTestServer(t, true)
	req = httptest.NewRequest(http.MethodPost, "/api/v1/folders", bytes.NewBufferString(`{"name":"Blocked"}`))
	rec = httptest.NewRecorder()
	ro.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("read-only expected 403, got %d", rec.Code)
	}
}
