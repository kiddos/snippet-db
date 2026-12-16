package db

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	_ "modernc.org/sqlite"
)

var (
	// ErrNotFound is returned when a requested record does not exist.
	ErrNotFound = errors.New("not found")
	// ErrInvalidInput is returned when client input fails validation.
	ErrInvalidInput = errors.New("invalid input")
)

// Store wraps the SQLite database connection and provides all persistence operations.
type Store struct {
	db *sql.DB
}

// Open opens (or creates) the SQLite database at dbPath, configures pragmas, and runs migrations.
func Open(dbPath string) (*Store, error) {
	sqlDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	// Keep a single connection so PRAGMA foreign_keys and WAL writes never hit SQLITE_BUSY.
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	pragmas := []string{
		"PRAGMA foreign_keys = ON;",
		"PRAGMA journal_mode = WAL;",
		"PRAGMA synchronous = NORMAL;",
		"PRAGMA busy_timeout = 5000;",
	}
	for _, p := range pragmas {
		if _, err := sqlDB.Exec(p); err != nil {
			_ = sqlDB.Close()
			return nil, fmt.Errorf("exec pragma %q: %w", p, err)
		}
	}

	s := &Store{db: sqlDB}
	if err := s.migrate(); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return s, nil
}

// Close checkpoints the WAL and closes the underlying SQLite connection.
func (s *Store) Close() error {
	if s.db == nil {
		return nil
	}
	_, _ = s.db.Exec("PRAGMA wal_checkpoint(TRUNCATE);")
	return s.db.Close()
}

// HealthStats returns the count of active (non-deleted) snippets.
func (s *Store) HealthStats() (int, error) {
	var count int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM snippets WHERE is_deleted = 0`).Scan(&count)
	return count, err
}

func (s *Store) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS folders (
	id          TEXT PRIMARY KEY,
	parent_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
	name        TEXT NOT NULL,
	sort_order  INTEGER NOT NULL DEFAULT 0,
	created_at  TEXT NOT NULL,
	updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snippets (
	id          TEXT PRIMARY KEY,
	folder_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
	title       TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	is_favorite INTEGER NOT NULL DEFAULT 0,
	is_deleted  INTEGER NOT NULL DEFAULT 0,
	created_at  TEXT NOT NULL,
	updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fragments (
	id          TEXT PRIMARY KEY,
	snippet_id  TEXT NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
	label       TEXT NOT NULL DEFAULT 'main',
	language    TEXT NOT NULL DEFAULT 'sql',
	content     TEXT NOT NULL DEFAULT '',
	sort_order  INTEGER NOT NULL DEFAULT 0,
	created_at  TEXT NOT NULL,
	updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
	id          TEXT PRIMARY KEY,
	name        TEXT NOT NULL UNIQUE,
	color       TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS snippet_tags (
	snippet_id  TEXT NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
	tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
	PRIMARY KEY (snippet_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_snippets_folder ON snippets(folder_id) WHERE is_deleted = 0;
CREATE INDEX IF NOT EXISTS idx_snippets_fav ON snippets(is_favorite) WHERE is_deleted = 0;
CREATE INDEX IF NOT EXISTS idx_fragments_snippet ON fragments(snippet_id, sort_order);

CREATE VIRTUAL TABLE IF NOT EXISTS snippets_fts USING fts5(
	snippet_id UNINDEXED,
	title,
	description,
	tags,
	folder,
	content,
	tokenize = "unicode61 tokenchars '_.'"
);
`
	_, err := s.db.Exec(schema)
	return err
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}
