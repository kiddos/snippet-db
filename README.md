# Snippet DB

A lightweight, local-first code snippet manager built as a single Go binary with an embedded web UI (Preact + CodeMirror 6) and SQLite FTS5 storage.

## Prerequisites

- **Go** `1.26+`
- **Node.js** and **npm** (for building the web frontend)
- **make** (optional; commands can also be run directly)

## Quick Start

1. **Install frontend dependencies** (first time only):

   ```bash
   cd web && npm install && cd ..
   ```

2. **Build the frontend and Go binary**:

   ```bash
   make build
   ```

   This builds `web/` into `internal/web/dist` and compiles the `./snippet-db` binary.

   *(Without `make`:)*
   ```bash
   cd web && npm run build && cd ..
   go build -ldflags="-s -w" -o snippet-db ./cmd/snippet-db
   ```

3. **Start the application**:

   ```bash
   ./snippet-db --open
   ```

   By default, the server listens on `http://127.0.0.1:8080` and stores data in `./snippets.db`.

## CLI Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--db` | `./snippets.db` | Path to the SQLite database file |
| `--host` | `127.0.0.1` | Bind address |
| `--port` | `8080` | HTTP port |
| `--read-only` | `false` | Serve in read-only mode (disables mutations) |
| `--open` | `false` | Open the browser automatically on startup |
| `--version` | `false` | Print version and exit |

## Development

To run with hot-reloading for the frontend:

1. Start the Go backend (serves API on `127.0.0.1:8080`):
   ```bash
   make dev
   ```
2. In a separate terminal, start the Vite dev server (proxies `/api` to `http://127.0.0.1:8080`):
   ```bash
   cd web && npm run dev
   ```

## Testing & Cleanup

- **Run Go tests**:
  ```bash
  make test
  ```
- **Run frontend tests**:
  ```bash
  cd web && npm test
  ```
- **Clean build artifacts**:
  ```bash
  make clean
  ```
