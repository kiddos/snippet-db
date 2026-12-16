package db

import (
	"database/sql"
	"strings"

	"github.com/google/uuid"
)

// ListSnippets searches and lists snippets matching params, ordered by FTS5 relevance or updated_at.
func (s *Store) ListSnippets(params SearchParams) ([]Snippet, error) {
	pq := parseSearchQuery(params.Query)

	lang := strings.TrimSpace(params.Language)
	if lang == "" {
		lang = pq.Language
	}
	tag := strings.TrimSpace(params.Tag)
	if tag == "" {
		tag = pq.Tag
	}
	fav := params.Favorite
	if fav == nil {
		fav = pq.Favorite
	}

	var args []any
	var joins []string
	var where []string

	deletedVal := 0
	if params.Deleted {
		deletedVal = 1
	}
	where = append(where, "s.is_deleted = ?")
	args = append(args, deletedVal)

	if pq.FTSExpr != "" {
		joins = append(joins, "JOIN snippets_fts fts ON fts.snippet_id = s.id")
		where = append(where, "snippets_fts MATCH ?")
		args = append(args, pq.FTSExpr)
	}

	if params.FolderID == "uncategorized" {
		where = append(where, "s.folder_id IS NULL")
	} else if params.FolderID != "" {
		where = append(where, "s.folder_id = ?")
		args = append(args, params.FolderID)
	} else if pq.Folder != "" {
		joins = append(joins, "LEFT JOIN folders fl ON fl.id = s.folder_id")
		where = append(where, "LOWER(COALESCE(fl.name, '')) LIKE LOWER(?)")
		args = append(args, "%"+pq.Folder+"%")
	}

	if lang != "" {
		where = append(where, "EXISTS (SELECT 1 FROM fragments fr WHERE fr.snippet_id = s.id AND LOWER(fr.language) = LOWER(?))")
		args = append(args, lang)
	}

	if tag != "" {
		where = append(where, "EXISTS (SELECT 1 FROM snippet_tags st JOIN tags t ON t.id = st.tag_id WHERE st.snippet_id = s.id AND LOWER(t.name) = LOWER(?))")
		args = append(args, tag)
	}

	if fav != nil {
		favInt := 0
		if *fav {
			favInt = 1
		}
		where = append(where, "s.is_favorite = ?")
		args = append(args, favInt)
	}

	orderBy := "s.updated_at DESC"
	if pq.FTSExpr != "" {
		orderBy = "bm25(snippets_fts, 10.0, 5.0, 5.0, 3.0, 1.0) ASC, s.updated_at DESC"
	}

	query := `
		SELECT s.id, COALESCE(s.folder_id, ''), s.title, s.description, s.is_favorite, s.is_deleted, s.created_at, s.updated_at
		FROM snippets s
	` + strings.Join(joins, "\n") + `
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY ` + orderBy

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var snippets []Snippet
	for rows.Next() {
		var sn Snippet
		var favInt, delInt int
		if err := rows.Scan(&sn.ID, &sn.FolderID, &sn.Title, &sn.Description, &favInt, &delInt, &sn.CreatedAt, &sn.UpdatedAt); err != nil {
			return nil, err
		}
		sn.IsFavorite = favInt != 0
		sn.IsDeleted = delInt != 0
		sn.Fragments = []Fragment{}
		sn.Tags = []Tag{}
		snippets = append(snippets, sn)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(snippets) == 0 {
		return []Snippet{}, nil
	}

	if err := s.hydrateSnippets(snippets); err != nil {
		return nil, err
	}
	return snippets, nil
}

// GetSnippet returns a single snippet with its fragments and tags.
func (s *Store) GetSnippet(id string) (*Snippet, error) {
	var sn Snippet
	var favInt, delInt int
	err := s.db.QueryRow(`
		SELECT id, COALESCE(folder_id, ''), title, description, is_favorite, is_deleted, created_at, updated_at
		FROM snippets WHERE id = ?
	`, id).Scan(&sn.ID, &sn.FolderID, &sn.Title, &sn.Description, &favInt, &delInt, &sn.CreatedAt, &sn.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	sn.IsFavorite = favInt != 0
	sn.IsDeleted = delInt != 0
	sn.Fragments = []Fragment{}
	sn.Tags = []Tag{}

	list := []Snippet{sn}
	if err := s.hydrateSnippets(list); err != nil {
		return nil, err
	}
	return &list[0], nil
}

func (s *Store) hydrateSnippets(snippets []Snippet) error {
	idxByID := make(map[string]int, len(snippets))
	placeholders := make([]string, len(snippets))
	args := make([]any, len(snippets))
	for i := range snippets {
		idxByID[snippets[i].ID] = i
		placeholders[i] = "?"
		args[i] = snippets[i].ID
	}
	inClause := strings.Join(placeholders, ",")

	fragRows, err := s.db.Query(`
		SELECT id, snippet_id, label, language, content, sort_order, created_at, updated_at
		FROM fragments
		WHERE snippet_id IN (`+inClause+`)
		ORDER BY sort_order ASC, created_at ASC
	`, args...)
	if err != nil {
		return err
	}
	for fragRows.Next() {
		var f Fragment
		if err := fragRows.Scan(&f.ID, &f.SnippetID, &f.Label, &f.Language, &f.Content, &f.SortOrder, &f.CreatedAt, &f.UpdatedAt); err != nil {
			_ = fragRows.Close()
			return err
		}
		if idx, ok := idxByID[f.SnippetID]; ok {
			snippets[idx].Fragments = append(snippets[idx].Fragments, f)
		}
	}
	if err := fragRows.Close(); err != nil {
		return err
	}

	tagRows, err := s.db.Query(`
		SELECT st.snippet_id, t.id, t.name, t.color
		FROM snippet_tags st
		JOIN tags t ON t.id = st.tag_id
		WHERE st.snippet_id IN (`+inClause+`)
		ORDER BY LOWER(t.name) ASC
	`, args...)
	if err != nil {
		return err
	}
	for tagRows.Next() {
		var sid string
		var t Tag
		if err := tagRows.Scan(&sid, &t.ID, &t.Name, &t.Color); err != nil {
			_ = tagRows.Close()
			return err
		}
		if idx, ok := idxByID[sid]; ok {
			snippets[idx].Tags = append(snippets[idx].Tags, t)
		}
	}
	return tagRows.Close()
}

// CreateSnippet creates a new snippet with fragments, tags, and FTS5 index entry.
func (s *Store) CreateSnippet(input SnippetCreateInput) (*Snippet, error) {
	title := strings.TrimSpace(input.Title)
	if title == "" {
		title = "Untitled Snippet"
	}
	folderID := strings.TrimSpace(input.FolderID)

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	if folderID != "" {
		var exists int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM folders WHERE id = ?`, folderID).Scan(&exists); err != nil {
			return nil, err
		}
		if exists == 0 {
			return nil, ErrNotFound
		}
	}

	now := nowISO()
	snippetID := uuid.NewString()

	var folderVal any
	if folderID != "" {
		folderVal = folderID
	}
	favInt := 0
	if input.IsFavorite {
		favInt = 1
	}

	if _, err := tx.Exec(`
		INSERT INTO snippets (id, folder_id, title, description, is_favorite, is_deleted, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, 0, ?, ?)
	`, snippetID, folderVal, title, input.Description, favInt, now, now); err != nil {
		return nil, err
	}

	frags := input.Fragments
	if len(frags) == 0 {
		frags = []FragmentInput{{Label: "query.sql", Language: "sql", Content: ""}}
	}
	if err := replaceFragmentsTx(tx, snippetID, frags, now); err != nil {
		return nil, err
	}
	if err := replaceTagsTx(tx, snippetID, input.Tags); err != nil {
		return nil, err
	}
	if err := syncSnippetFTS(tx, snippetID); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSnippet(snippetID)
}

// UpdateSnippet updates a snippet's metadata, tags, and/or fragments atomically.
func (s *Store) UpdateSnippet(id string, input SnippetUpdateInput) (*Snippet, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	var folderID sql.NullString
	var title, description string
	var favInt int
	err = tx.QueryRow(`
		SELECT folder_id, title, description, is_favorite
		FROM snippets WHERE id = ?
	`, id).Scan(&folderID, &title, &description, &favInt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}

	if input.Title != nil {
		trimmed := strings.TrimSpace(*input.Title)
		if trimmed == "" {
			return nil, ErrInvalidInput
		}
		title = trimmed
	}
	if input.Description != nil {
		description = *input.Description
	}
	if input.IsFavorite != nil {
		if *input.IsFavorite {
			favInt = 1
		} else {
			favInt = 0
		}
	}
	if input.FolderID != nil {
		fid := strings.TrimSpace(*input.FolderID)
		if fid == "" {
			folderID = sql.NullString{Valid: false}
		} else {
			var exists int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM folders WHERE id = ?`, fid).Scan(&exists); err != nil {
				return nil, err
			}
			if exists == 0 {
				return nil, ErrNotFound
			}
			folderID = sql.NullString{String: fid, Valid: true}
		}
	}

	now := nowISO()
	if _, err := tx.Exec(`
		UPDATE snippets SET folder_id = ?, title = ?, description = ?, is_favorite = ?, updated_at = ?
		WHERE id = ?
	`, folderID, title, description, favInt, now, id); err != nil {
		return nil, err
	}

	if input.Fragments != nil {
		if len(*input.Fragments) == 0 {
			return nil, ErrInvalidInput
		}
		if err := replaceFragmentsTx(tx, id, *input.Fragments, now); err != nil {
			return nil, err
		}
	}

	if input.Tags != nil {
		if err := replaceTagsTx(tx, id, *input.Tags); err != nil {
			return nil, err
		}
	}

	if err := syncSnippetFTS(tx, id); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSnippet(id)
}

// DeleteSnippet soft-deletes a snippet (or permanently deletes it if permanent is true).
func (s *Store) DeleteSnippet(id string, permanent bool) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if permanent {
		res, err := tx.Exec(`DELETE FROM snippets WHERE id = ?`, id)
		if err != nil {
			return err
		}
		affected, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if affected == 0 {
			return ErrNotFound
		}
		if _, err := tx.Exec(`DELETE FROM snippets_fts WHERE snippet_id = ?`, id); err != nil {
			return err
		}
	} else {
		res, err := tx.Exec(`UPDATE snippets SET is_deleted = 1, updated_at = ? WHERE id = ?`, nowISO(), id)
		if err != nil {
			return err
		}
		affected, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if affected == 0 {
			return ErrNotFound
		}
	}

	return tx.Commit()
}

// RestoreSnippet restores a soft-deleted snippet from Trash.
func (s *Store) RestoreSnippet(id string) error {
	res, err := s.db.Exec(`UPDATE snippets SET is_deleted = 0, updated_at = ? WHERE id = ?`, nowISO(), id)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return ErrNotFound
	}
	return nil
}

// ListTags returns all tags with active (non-deleted) snippet counts.
func (s *Store) ListTags() ([]Tag, error) {
	rows, err := s.db.Query(`
		SELECT t.id, t.name, t.color, COUNT(s.id) AS cnt
		FROM tags t
		LEFT JOIN snippet_tags st ON st.tag_id = t.id
		LEFT JOIN snippets s ON s.id = st.snippet_id AND s.is_deleted = 0
		GROUP BY t.id
		ORDER BY LOWER(t.name) ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tags := []Tag{}
	for rows.Next() {
		var t Tag
		if err := rows.Scan(&t.ID, &t.Name, &t.Color, &t.SnippetCount); err != nil {
			return nil, err
		}
		tags = append(tags, t)
	}
	return tags, rows.Err()
}

// DeleteTag removes a tag and updates FTS5 for any snippets that used it.
func (s *Store) DeleteTag(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	rows, err := tx.Query(`SELECT snippet_id FROM snippet_tags WHERE tag_id = ?`, id)
	if err != nil {
		return err
	}
	var sids []string
	for rows.Next() {
		var sid string
		if err := rows.Scan(&sid); err != nil {
			_ = rows.Close()
			return err
		}
		sids = append(sids, sid)
	}
	if err := rows.Close(); err != nil {
		return err
	}

	res, err := tx.Exec(`DELETE FROM tags WHERE id = ?`, id)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return ErrNotFound
	}

	for _, sid := range sids {
		if err := syncSnippetFTS(tx, sid); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func replaceFragmentsTx(tx *sql.Tx, snippetID string, frags []FragmentInput, now string) error {
	if _, err := tx.Exec(`DELETE FROM fragments WHERE snippet_id = ?`, snippetID); err != nil {
		return err
	}
	for i, f := range frags {
		id := strings.TrimSpace(f.ID)
		if id == "" {
			id = uuid.NewString()
		}
		label := strings.TrimSpace(f.Label)
		if label == "" {
			label = "fragment"
		}
		lang := strings.TrimSpace(strings.ToLower(f.Language))
		if lang == "" {
			lang = "text"
		}
		if _, err := tx.Exec(`
			INSERT INTO fragments (id, snippet_id, label, language, content, sort_order, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`, id, snippetID, label, lang, f.Content, i, now, now); err != nil {
			return err
		}
	}
	return nil
}

func replaceTagsTx(tx *sql.Tx, snippetID string, tagNames []string) error {
	if _, err := tx.Exec(`DELETE FROM snippet_tags WHERE snippet_id = ?`, snippetID); err != nil {
		return err
	}
	seen := make(map[string]bool)
	for _, raw := range tagNames {
		name := strings.TrimSpace(raw)
		if name == "" {
			continue
		}
		lower := strings.ToLower(name)
		if seen[lower] {
			continue
		}
		seen[lower] = true

		tagID, _, err := ensureTagTx(tx, name)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO snippet_tags (snippet_id, tag_id) VALUES (?, ?)`, snippetID, tagID); err != nil {
			return err
		}
	}
	return nil
}

func ensureTagTx(tx *sql.Tx, name string) (string, bool, error) {
	var id string
	err := tx.QueryRow(`SELECT id FROM tags WHERE LOWER(name) = LOWER(?)`, name).Scan(&id)
	if err == nil {
		return id, false, nil
	}
	if err != sql.ErrNoRows {
		return "", false, err
	}
	id = uuid.NewString()
	_, err = tx.Exec(`INSERT INTO tags (id, name, color) VALUES (?, ?, '')`, id, name)
	if err != nil {
		return "", false, err
	}
	return id, true, nil
}
