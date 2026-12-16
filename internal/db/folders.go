package db

import (
	"database/sql"
	"strings"

	"github.com/google/uuid"
)

// ListFolders returns all folders ordered by sort_order and name.
func (s *Store) ListFolders() ([]Folder, error) {
	rows, err := s.db.Query(`
		SELECT id, COALESCE(parent_id, ''), name, sort_order, created_at, updated_at
		FROM folders
		ORDER BY sort_order ASC, LOWER(name) ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	folders := []Folder{}
	for rows.Next() {
		var f Folder
		if err := rows.Scan(&f.ID, &f.ParentID, &f.Name, &f.SortOrder, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, err
		}
		folders = append(folders, f)
	}
	return folders, rows.Err()
}

// CreateFolder creates a new folder.
func (s *Store) CreateFolder(name, parentID string) (*Folder, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, ErrInvalidInput
	}
	parentID = strings.TrimSpace(parentID)

	if parentID != "" {
		var exists int
		if err := s.db.QueryRow(`SELECT COUNT(*) FROM folders WHERE id = ?`, parentID).Scan(&exists); err != nil {
			return nil, err
		}
		if exists == 0 {
			return nil, ErrNotFound
		}
	}

	now := nowISO()
	f := &Folder{
		ID:        uuid.NewString(),
		ParentID:  parentID,
		Name:      name,
		SortOrder: 0,
		CreatedAt: now,
		UpdatedAt: now,
	}

	var parentVal any
	if parentID != "" {
		parentVal = parentID
	}

	_, err := s.db.Exec(`
		INSERT INTO folders (id, parent_id, name, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`, f.ID, parentVal, f.Name, f.SortOrder, f.CreatedAt, f.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return f, nil
}

// UpdateFolder updates a folder's name, parent, or sort order.
func (s *Store) UpdateFolder(id string, name *string, parentID *string, sortOrder *int) (*Folder, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	var cur Folder
	err = tx.QueryRow(`
		SELECT id, COALESCE(parent_id, ''), name, sort_order, created_at, updated_at
		FROM folders WHERE id = ?
	`, id).Scan(&cur.ID, &cur.ParentID, &cur.Name, &cur.SortOrder, &cur.CreatedAt, &cur.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}

	nameChanged := false
	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if trimmed == "" {
			return nil, ErrInvalidInput
		}
		if trimmed != cur.Name {
			cur.Name = trimmed
			nameChanged = true
		}
	}

	if parentID != nil {
		newParent := strings.TrimSpace(*parentID)
		if newParent == id {
			return nil, ErrInvalidInput
		}
		if newParent != "" {
			// Verify parent exists and check for cycles.
			isCycle, err := isFolderDescendant(tx, id, newParent)
			if err != nil {
				return nil, err
			}
			if isCycle {
				return nil, ErrInvalidInput
			}
			var exists int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM folders WHERE id = ?`, newParent).Scan(&exists); err != nil {
				return nil, err
			}
			if exists == 0 {
				return nil, ErrNotFound
			}
		}
		cur.ParentID = newParent
	}

	if sortOrder != nil {
		cur.SortOrder = *sortOrder
	}
	cur.UpdatedAt = nowISO()

	var parentVal any
	if cur.ParentID != "" {
		parentVal = cur.ParentID
	}

	if _, err := tx.Exec(`
		UPDATE folders SET name = ?, parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?
	`, cur.Name, parentVal, cur.SortOrder, cur.UpdatedAt, cur.ID); err != nil {
		return nil, err
	}

	if nameChanged {
		if err := syncFolderSnippetsFTS(tx, cur.ID); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &cur, nil
}

// DeleteFolder removes a folder. Child folders and snippets become uncategorized (parent_id/folder_id = NULL).
func (s *Store) DeleteFolder(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Collect affected snippet IDs before deleting folder so we can refresh FTS.
	rows, err := tx.Query(`SELECT id FROM snippets WHERE folder_id = ?`, id)
	if err != nil {
		return err
	}
	var snippetIDs []string
	for rows.Next() {
		var sid string
		if err := rows.Scan(&sid); err != nil {
			_ = rows.Close()
			return err
		}
		snippetIDs = append(snippetIDs, sid)
	}
	if err := rows.Close(); err != nil {
		return err
	}

	res, err := tx.Exec(`DELETE FROM folders WHERE id = ?`, id)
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

	for _, sid := range snippetIDs {
		if err := syncSnippetFTS(tx, sid); err != nil {
			return err
		}
	}

	return tx.Commit()
}

func isFolderDescendant(tx *sql.Tx, ancestorID, targetID string) (bool, error) {
	cur := targetID
	visited := make(map[string]bool)
	for cur != "" {
		if cur == ancestorID {
			return true, nil
		}
		if visited[cur] {
			return false, nil
		}
		visited[cur] = true
		var parent sql.NullString
		err := tx.QueryRow(`SELECT parent_id FROM folders WHERE id = ?`, cur).Scan(&parent)
		if err == sql.ErrNoRows {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		cur = parent.String
	}
	return false, nil
}
