# Snippet DB — Design Specification

## 1. Overview & Goals

**Snippet DB** is a lightweight, local-first web application for storing, organizing, and rapidly retrieving code snippets—with first-class support for **Python** and **SQL**. Inspired by [massCode](reference/masscode) but engineered for minimal server resource usage and effortless portability.

### Core Requirements
- **Organization**: Nested folders, tags, favorites, and multi-tab (multi-fragment) snippets.
- **Fast Retrieval**: Sub-millisecond full-text search via SQLite FTS5, `Cmd/Ctrl+K` command palette, filter chips, and 1-click copy.
- **Local & Portable Data Store**: Everything lives in a single SQLite `.db` file that can be copied to another machine, plus selective JSON / `.zip` export & import for sharing with colleagues.
- **Minimal-Resource Web Server**: Single Go binary with embedded frontend assets (`embed.FS`), targeting ~10–20 MB RAM at idle and zero external runtime dependencies.

---

## 2. Architecture & Tech Stack

```
┌──────────────────────────────────────────────────────────┐
│                  Single Go Binary                        │
│                                                          │
│  ┌────────────────────┐    ┌──────────────────────────┐  │
│  │  HTTP Server       │    │  Embedded Web UI         │  │
│  │  (net/http + chi   │    │  (embed.FS)              │  │
│  │   or stdlib mux)   │◄──►│  Lightweight SPA +       │  │
│  └─────────┬──────────┘    │  CodeMirror 6            │  │
│            │               └──────────────────────────┘  │
│  ┌─────────▼──────────┐                                  │
│  │  SQLite + FTS5     │                                  │
│  │  (modernc.org/sqlite                                  │
│  │   or go-sqlite3)   │                                  │
│  └─────────┬──────────┘                                  │
└────────────┼─────────────────────────────────────────────┘
             │
             ▼
     snippets.db (single portable file)
```

| Layer | Choice | Rationale |
|---|---|---|
| **Backend** | Go (`net/http` stdlib routing, Go 1.22+) | Low memory (~10–20 MB), fast startup, single static binary |
| **Database** | SQLite with FTS5 (`modernc.org/sqlite` for pure-Go CGO-free builds) | Zero external DB server, ACID, single portable file, instant full-text search |
| **Frontend** | Preact or Svelte + Vite + Tailwind CSS (embedded via `embed.FS`) | Tiny bundle, fast rendering, no runtime Node.js needed |
| **Editor** | CodeMirror 6 | Modular, lightweight, native Python, SQL, Markdown, JSON, Bash highlighting |

---

## 3. CLI & Runtime Configuration

The compiled binary (`snippet-db`) runs a local HTTP server with minimal flags:

```text
snippet-db [flags]

Flags:
  --db string       Path to SQLite database file (default "./snippets.db")
  --host string     Bind address (default "127.0.0.1")
  --port int        HTTP port (default 8080)
  --read-only       Serve in read-only mode (disables mutations; useful when sharing)
  --open            Open browser automatically on startup
  --version         Print version and exit
```

- **Default Security**: Binds to `127.0.0.1` by default; no login required for local personal use.
- **Read-Only Mode**: `--read-only` rejects `POST`/`PUT`/`PATCH`/`DELETE` mutation endpoints with `403 Forbidden` and hides edit controls in the UI, allowing safe temporary sharing on a LAN (`--host 0.0.0.0 --read-only`).

---

## 4. Data Model & SQLite Schema

### 4.1 Entities
- **Folder**: Hierarchical tree (`id`, `parent_id`, `name`, `sort_order`, `created_at`, `updated_at`).
- **Snippet**: Logical entry (`id`, `folder_id`, `title`, `description`, `is_favorite`, `is_deleted`, `created_at`, `updated_at`).
- **Fragment**: Ordered tab inside a snippet (`id`, `snippet_id`, `label`, `language`, `content`, `sort_order`, `created_at`, `updated_at`). A snippet has $\ge 1$ fragments (e.g., `query.sql` + `transform.py` + `notes.md`).
- **Tag**: Flat label (`id`, `name`, `color`).
- **SnippetTag**: Many-to-many join (`snippet_id`, `tag_id`).

### 4.2 SQLite Schema

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE folders (
    id          TEXT PRIMARY KEY,
    parent_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
    name        TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE snippets (
    id          TEXT PRIMARY KEY,
    folder_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    is_deleted  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE fragments (
    id          TEXT PRIMARY KEY,
    snippet_id  TEXT NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
    label       TEXT NOT NULL DEFAULT 'main',
    language    TEXT NOT NULL DEFAULT 'sql',
    content     TEXT NOT NULL DEFAULT '',
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE tags (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    color       TEXT NOT NULL DEFAULT ''
);

CREATE TABLE snippet_tags (
    snippet_id  TEXT NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (snippet_id, tag_id)
);

CREATE INDEX idx_snippets_folder ON snippets(folder_id) WHERE is_deleted = 0;
CREATE INDEX idx_snippets_fav ON snippets(is_favorite) WHERE is_deleted = 0;
CREATE INDEX idx_fragments_snippet ON fragments(snippet_id, sort_order);
```

### 4.3 Full-Text Search (FTS5)

A dedicated FTS5 virtual table indexes each snippet's searchable text (title, description, folder name, tag names, and concatenated fragment labels + code):

```sql
CREATE VIRTUAL TABLE snippets_fts USING fts5(
    snippet_id UNINDEXED,
    title,
    description,
    tags,
    folder,
    content,
    tokenize = 'unicode61 tokenchars "_."'
);
```

- `tokenchars "_."` ensures identifiers like `user_id`, `pg_stat_activity`, or `df.groupby` are tokenized cleanly for exact and prefix matching.
- The backend updates the `snippets_fts` row atomically inside the same transaction whenever a snippet, its fragments, its tags, or its folder changes.

---

## 5. Fast Search & Retrieval

### 5.1 Query Capabilities
- **Instant Prefix & Keyword Search**: Typing `select join` or `pandas merge` queries FTS5 with prefix matching (`term*`) and BM25 ranking, returning highlighted matches in `< 5 ms`.
- **Inline Search Operators**:
  - `lang:sql` / `lang:python` — filter by fragment language
  - `tag:analytics` — filter by tag
  - `folder:etl` — filter by folder name
  - `is:fav` — favorites only
- **Filter Chips**: Clickable UI chips for quick filtering without typing operators.

### 5.2 Command Palette (`Cmd/Ctrl + K`)
- Opens an overlay anywhere in the app.
- Arrow keys (`↑`/`↓`) navigate results, `Enter` opens the snippet, `Cmd/Ctrl + Enter` copies the primary fragment directly to clipboard and shows a toast.

---

## 6. HTTP API Design

All endpoints live under `/api/v1` and return JSON.

### Folders
- `GET /api/v1/folders` — list all folders (flat list with `parent_id`, assembled into a tree client-side)
- `POST /api/v1/folders` — create folder
- `PATCH /api/v1/folders/{id}` — rename / move / reorder folder
- `DELETE /api/v1/folders/{id}` — delete folder (moves child snippets to Uncategorized or deletes if requested)

### Snippets & Fragments
- `GET /api/v1/snippets` — list/search snippets (`?q=...&folder_id=...&tag=...&lang=...&favorite=1&deleted=0`)
- `GET /api/v1/snippets/{id}` — get full snippet with ordered `fragments` and `tags`
- `POST /api/v1/snippets` — create snippet with initial fragments and tags
- `PATCH /api/v1/snippets/{id}` — update snippet metadata, tags, or fragments
- `DELETE /api/v1/snippets/{id}` — soft-delete (`?permanent=1` for hard delete)
- `POST /api/v1/snippets/{id}/restore` — restore from trash

### Tags
- `GET /api/v1/tags` — list all tags with snippet counts
- `DELETE /api/v1/tags/{id}` — delete unused or target tag

### Export & Import
- `GET /api/v1/export/json` — export full DB or filtered subset (`?folder_id=...` or `?tag=...`) as portable JSON bundle
- `GET /api/v1/export/zip` — export full DB or filtered subset as a `.zip` of human-readable folders + `.sql` / `.py` / `.md` files
- `POST /api/v1/import/json` — import Snippet DB JSON bundle (with conflict-free ID generation or skip/duplicate handling)
- `POST /api/v1/import/masscode` — import `massCode` JSON export (`db.json` / exported `.json`), mapping folders, tags, snippets, and multi-tab `content` fragments

### System
- `GET /api/v1/health` — server status, DB path, read-only flag, snippet count

---

## 7. Portability, Export/Import & Colleague Sharing

1. **Direct `.db` File Copy**:
   - Copy `snippets.db` to a USB drive, cloud sync folder, or another computer and run `snippet-db --db /path/to/snippets.db`.
   - Before copying while running, the server can checkpoint WAL (`PRAGMA wal_checkpoint(TRUNCATE)`) on clean shutdown or via an export/backup endpoint (`GET /api/v1/export/db` using SQLite `VACUUM INTO` for a safe hot backup).
2. **Selective JSON Bundle Sharing**:
   - Export a specific folder (e.g., `"Postgres Maintenance"`) or tag (e.g., `"onboarding"`) as a `.json` file.
   - Colleagues import that `.json` into their own `snippet-db` instance; incoming IDs are remapped or deduplicated so existing snippets are never overwritten.
3. **Human-Readable `.zip` Export**:
   - Exports folders as directories and multi-fragment snippets as `<snippet-title>/<fragment-label>.<ext>` (`.py`, `.sql`, `.md`, etc.) with metadata frontmatter or a `README.md`, usable even without running the app.
4. **massCode Migration**:
   - Parses `massCode` JSON format (folders, tags, snippets with `content: [{ label, language, value }]`), preserving hierarchy and multi-tab fragments.

---

## 8. Web UI & Editor Design

### 8.1 3-Pane Layout
1. **Left Sidebar (~220px, collapsible)**:
   - Smart views: **All Snippets**, **Favorites**, **Uncategorized**, **Trash**
   - **Folders** (nested tree with counts, context menu to create/rename/delete)
   - **Tags** (clickable list with counts)
   - **Import / Export** & **Theme Toggle** (Dark / Light) at bottom
2. **Middle List Pane (~280px)**:
   - Instant search bar + quick language filter pills (`All`, `SQL`, `Python`, `Other`)
   - Snippet cards showing title, language badges, tags, favorite star, and relative updated time
   - "+ New Snippet" button
3. **Right Editor Pane (flex-1)**:
   - Editable snippet title, folder selector, tag input, favorite toggle, delete button
   - Optional collapsible Markdown description/notes field
   - **Fragment Tabs**: Add/rename/reorder/delete tabs, per-tab language selector (`sql`, `python`, `markdown`, `json`, `bash`, `yaml`, `text`, etc.)
   - **Toolbar**:
     - **Copy** button (1-click copy; if `{{var}}` placeholders exist, opens a lightweight inline fill-in popover before copying)
     - **Format SQL** button (for SQL fragments, formats keywords/indentation cleanly)
     - Save status indicator (auto-saves with short debounce, e.g., 400ms, plus `Cmd/Ctrl+S`)

### 8.2 Keyboard Shortcuts
- `Cmd/Ctrl + K`: Open Command Palette
- `Cmd/Ctrl + N`: New Snippet
- `Cmd/Ctrl + S`: Force Save
- `Cmd/Ctrl + Shift + C`: Copy active fragment

---

## 9. Resource Budget & Performance Targets

- **Idle Server Memory**: `< 20 MB` RSS
- **Binary Size**: `< 20 MB` (Go binary + embedded gzipped frontend assets)
- **Search Latency**: `< 5 ms` for 10,000+ snippets via SQLite FTS5
- **Startup Time**: `< 100 ms`

---

## 10. Project Structure & Implementation Plan

```text
snippet-db/
├── cmd/snippet-db/
│   └── main.go              # CLI flags, server startup, graceful shutdown
├── internal/
│   ├── db/
│   │   ├── db.go            # SQLite connection, WAL, migrations
│   │   ├── fts.go           # FTS5 sync & query builder
│   │   ├── folders.go       # Folder CRUD
│   │   ├── snippets.go      # Snippet + Fragment + Tag CRUD
│   │   └── export.go        # JSON, ZIP, VACUUM INTO, massCode import
│   ├── api/
│   │   ├── router.go        # HTTP routes & middleware (read-only, logging)
│   │   └── handlers.go      # REST handlers
│   └── web/
│       └── embed.go         # go:embed dist/*
├── web/                     # Frontend SPA (Vite + Preact/Svelte + CodeMirror 6)
│   ├── package.json
│   └── src/
├── Makefile
├── go.mod
└── DESIGN.md
```

### Implementation Phases
1. **Phase 1 — Backend Core & SQLite/FTS5**: `go.mod`, schema migrations, CRUD for folders/snippets/fragments/tags, FTS5 indexing & search, unit tests.
2. **Phase 2 — HTTP API & Import/Export**: REST endpoints, JSON/ZIP export, JSON/massCode import, safe `.db` backup, API tests.
3. **Phase 3 — Embedded Frontend & CodeMirror 6**: 3-pane layout, folder tree, tag manager, multi-tab CodeMirror 6 editor (Python, SQL, Markdown, etc.), `Cmd/Ctrl+K` palette, SQL formatter, `{{var}}` copy popover, dark/light theme.
4. **Phase 4 — Integration & Verification**: Build single binary with `embed.FS`, verify memory footprint, end-to-end UI & search verification.
