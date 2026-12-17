# AGENTS.md

Guidance for AI coding agents working in `snippet-db`.

## Project Overview

`snippet-db` is a local-first code snippet manager packaged as a single Go binary with an embedded Preact + CodeMirror 6 web UI and SQLite FTS5 storage (`modernc.org/sqlite`, pure Go with no CGO).

## Repository Layout

- `cmd/snippet-db/main.go` — CLI entrypoint (`--db`, `--host`, `--port`, `--read-only`, `--open`, `--version`), HTTP server setup, and graceful shutdown.
- `internal/api/` — HTTP API (`router.go`, `handlers.go`, `api_test.go`) built with standard library `net/http` (`http.ServeMux` method/path routing), `readOnlyMiddleware`, and `spaHandler`.
- `internal/db/` — SQLite persistence (`db.go`, `models.go`, `folders.go`, `snippets.go`, `fts.go`, `export.go`, `store_test.go`).
- `internal/web/embed.go` — Embeds `internal/web/dist` (`//go:embed all:dist`) for serving the built SPA.
- `web/` — Frontend (Preact, TypeScript, Vite, Tailwind CSS v4, CodeMirror 6, Vitest):
  - `src/App.tsx` — Top-level state, keyboard shortcuts, localStorage persistence.
  - `src/api.ts` — Typed `fetch` wrapper for `/api/v1/*`.
  - `src/types.ts` — Shared TypeScript interfaces, `ViewMode`, `LANGUAGES`, and font-size constants.
  - `src/components/` — UI components (`Sidebar`, `SnippetList`, `EditorPane`, `CodeEditor`, `CommandPalette`, `ConfirmModal`, `ImportExportModal`) and Vitest component/integration tests (`*.test.tsx`).

## Common Commands

### Build & Run

- **Full build** (builds `web/` into `internal/web/dist`, then compiles `./snippet-db`):
  ```bash
  make build
  ```
- **Run backend in dev mode** (serves API on `127.0.0.1:8080` using `./snippets.db`):
  ```bash
  make dev
  ```
- **Run frontend dev server** (proxies `/api` to `http://127.0.0.1:8080`):
  ```bash
  cd web && npm run dev
  ```
- **Clean build artifacts** (removes `./snippet-db` and `internal/web/dist/*`, preserving `.gitkeep`):
  ```bash
  make clean
  ```

### Test & Typecheck

- **Go tests**:
  ```bash
  make test
  # or: go test -v ./...
  ```
- **Frontend tests (Vitest + jsdom)**:
  ```bash
  cd web && npm test
  ```
- **Frontend typecheck**:
  ```bash
  cd web && ./node_modules/.bin/tsc --noEmit
  ```
  (Also runs automatically as part of `cd web && npm run build`.)

## Architecture & Conventions

### Embedded Frontend Assets
- `web/vite.config.ts` outputs production bundles directly to `../internal/web/dist`.
- `internal/web/embed.go` embeds `all:dist`. Whenever frontend code changes, run `make build-web` (`cd web && npm run build`) before `go build` / `make build` so the Go binary serves the updated assets.
- Keep `internal/web/dist/.gitkeep` intact so `go:embed` succeeds on a clean checkout.

### Database & FTS5 Search
- `internal/db/db.go` opens SQLite with `SetMaxOpenConns(1)` and `SetMaxIdleConns(1)`, enabling `PRAGMA foreign_keys = ON`, `WAL` mode, `NORMAL` synchronous, and `busy_timeout = 5000` to avoid `SQLITE_BUSY`.
- `snippets_fts` is an FTS5 virtual table (`tokenize = "unicode61 tokenchars '_.'"`). Any mutation to snippets, fragments, tags, or folder names must keep `snippets_fts` in sync inside the same transaction using `syncSnippetFTS` or `syncFolderSnippetsFTS` (`internal/db/fts.go`).
- `parseSearchQuery` (`internal/db/fts.go`) extracts inline operators (`lang:`, `tag:`, `folder:`, `is:fav`, `is:favorite`) and converts remaining terms into sanitized FTS5 prefix queries.

### HTTP API & Error Handling
- All API routes live under `/api/v1/` in `internal/api/router.go`.
- `readOnlyMiddleware` rejects non-`GET`/`HEAD`/`OPTIONS` requests to `/api/` with `403` when `--read-only` is set.
- Store methods return `db.ErrNotFound` or `db.ErrInvalidInput`; handlers translate these via `writeStoreError` (`internal/api/handlers.go`) to `404` / `400` JSON responses (`{"error": "..."}`), which `web/src/api.ts` parses for user-facing error messages.

### Frontend Conventions
- Uses Preact (`"jsxImportSource": "preact"` in `web/tsconfig.json`), not React.
- TypeScript is configured with `"strict": true`, `"noUnusedLocals": true`, and `"noUnusedParameters": true`.
- CodeMirror 6 integration in `web/src/components/CodeEditor.tsx` must avoid feedback loops when syncing external updates (e.g., SQL formatting or snippet switching); see `web/src/components/CodeEditor.test.tsx` when modifying editor state synchronization.
