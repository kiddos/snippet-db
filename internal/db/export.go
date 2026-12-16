package db

import (
	"archive/zip"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"strings"

	"github.com/google/uuid"
)

// BackupDB creates a consistent standalone SQLite backup at destPath using VACUUM INTO.
func (s *Store) BackupDB(destPath string) error {
	_ = os.Remove(destPath)
	_, err := s.db.Exec(`VACUUM INTO ?`, destPath)
	return err
}

// ExportJSON exports snippets and relevant folders into a portable ExportBundle.
func (s *Store) ExportJSON(folderID, tagName string) (*ExportBundle, error) {
	allFolders, err := s.ListFolders()
	if err != nil {
		return nil, err
	}

	folderByID := make(map[string]Folder, len(allFolders))
	childrenByParent := make(map[string][]Folder)
	for _, f := range allFolders {
		folderByID[f.ID] = f
		childrenByParent[f.ParentID] = append(childrenByParent[f.ParentID], f)
	}

	var snippets []Snippet
	var exportFolders []Folder

	if folderID != "" {
		if _, ok := folderByID[folderID]; !ok {
			return nil, ErrNotFound
		}
		// Collect target folder and all descendants.
		allowed := make(map[string]bool)
		queue := []string{folderID}
		for len(queue) > 0 {
			cur := queue[0]
			queue = queue[1:]
			if allowed[cur] {
				continue
			}
			allowed[cur] = true
			exportFolders = append(exportFolders, folderByID[cur])
			for _, ch := range childrenByParent[cur] {
				queue = append(queue, ch.ID)
			}
		}

		allSnippets, err := s.ListSnippets(SearchParams{Tag: tagName, Deleted: false})
		if err != nil {
			return nil, err
		}
		for _, sn := range allSnippets {
			if allowed[sn.FolderID] {
				snippets = append(snippets, sn)
			}
		}
	} else if tagName != "" {
		snippets, err = s.ListSnippets(SearchParams{Tag: tagName, Deleted: false})
		if err != nil {
			return nil, err
		}
		// Include ancestor folders referenced by exported snippets.
		included := make(map[string]bool)
		for _, sn := range snippets {
			cur := sn.FolderID
			for cur != "" && !included[cur] {
				if f, ok := folderByID[cur]; ok {
					included[cur] = true
					exportFolders = append(exportFolders, f)
					cur = f.ParentID
				} else {
					break
				}
			}
		}
	} else {
		exportFolders = allFolders
		snippets, err = s.ListSnippets(SearchParams{Deleted: false})
		if err != nil {
			return nil, err
		}
	}

	if exportFolders == nil {
		exportFolders = []Folder{}
	}
	if snippets == nil {
		snippets = []Snippet{}
	}

	return &ExportBundle{
		Version:    1,
		ExportedAt: nowISO(),
		Folders:    exportFolders,
		Snippets:   snippets,
	}, nil
}

// ExportZIP writes snippets as human-readable files (.sql, .py, .md, etc.) inside a ZIP archive.
func (s *Store) ExportZIP(w io.Writer, folderID, tagName string) error {
	bundle, err := s.ExportJSON(folderID, tagName)
	if err != nil {
		return err
	}

	folderByID := make(map[string]Folder, len(bundle.Folders))
	for _, f := range bundle.Folders {
		folderByID[f.ID] = f
	}

	folderPath := func(fid string) string {
		if fid == "" {
			return "Uncategorized"
		}
		var parts []string
		visited := make(map[string]bool)
		cur := fid
		for cur != "" && !visited[cur] {
			visited[cur] = true
			f, ok := folderByID[cur]
			if !ok {
				break
			}
			parts = append([]string{sanitizeFilename(f.Name)}, parts...)
			cur = f.ParentID
		}
		if len(parts) == 0 {
			return "Uncategorized"
		}
		return path.Join(parts...)
	}

	zw := zip.NewWriter(w)
	usedPaths := make(map[string]int)

	for _, sn := range bundle.Snippets {
		dir := path.Join(folderPath(sn.FolderID), sanitizeFilename(sn.Title))
		if count, exists := usedPaths[dir]; exists {
			usedPaths[dir] = count + 1
			dir = fmt.Sprintf("%s-%d", dir, count+1)
		} else {
			usedPaths[dir] = 1
		}

		// Write README.md with metadata if description or tags exist.
		if sn.Description != "" || len(sn.Tags) > 0 {
			var md strings.Builder
			md.WriteString("# " + sn.Title + "\n\n")
			if len(sn.Tags) > 0 {
				var tnames []string
				for _, t := range sn.Tags {
					tnames = append(tnames, "`"+t.Name+"`")
				}
				md.WriteString("**Tags:** " + strings.Join(tnames, ", ") + "\n\n")
			}
			if sn.Description != "" {
				md.WriteString(sn.Description + "\n")
			}
			fw, err := zw.Create(path.Join(dir, "README.md"))
			if err != nil {
				_ = zw.Close()
				return err
			}
			if _, err := fw.Write([]byte(md.String())); err != nil {
				_ = zw.Close()
				return err
			}
		}

		usedFiles := make(map[string]int)
		for _, frag := range sn.Fragments {
			name := ensureExt(sanitizeFilename(frag.Label), frag.Language)
			if c, ok := usedFiles[name]; ok {
				usedFiles[name] = c + 1
				ext := path.Ext(name)
				base := strings.TrimSuffix(name, ext)
				name = fmt.Sprintf("%s-%d%s", base, c+1, ext)
			} else {
				usedFiles[name] = 1
			}
			fw, err := zw.Create(path.Join(dir, name))
			if err != nil {
				_ = zw.Close()
				return err
			}
			if _, err := fw.Write([]byte(frag.Content)); err != nil {
				_ = zw.Close()
				return err
			}
		}
	}

	return zw.Close()
}

// ImportJSON imports an ExportBundle without overwriting existing snippets.
func (s *Store) ImportJSON(bundle *ExportBundle) (*ImportResult, error) {
	if bundle == nil {
		return nil, ErrInvalidInput
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	res := &ImportResult{}
	now := nowISO()

	// Remap incoming folder IDs to existing or newly created folder IDs.
	// Process top-down so parents are created before children.
	folderMap := make(map[string]string)
	remaining := append([]Folder(nil), bundle.Folders...)
	for len(remaining) > 0 {
		progressed := false
		var next []Folder
		for _, f := range remaining {
			mappedParent := ""
			if f.ParentID != "" {
				p, ok := folderMap[f.ParentID]
				if !ok {
					// Check if parent still exists in remaining; if not, treat as root.
					hasParentInRemaining := false
					for _, cand := range remaining {
						if cand.ID == f.ParentID {
							hasParentInRemaining = true
							break
						}
					}
					if hasParentInRemaining {
						next = append(next, f)
						continue
					}
				} else {
					mappedParent = p
				}
			}

			fid, created, err := ensureFolderTx(tx, f.Name, mappedParent, now)
			if err != nil {
				return nil, err
			}
			if created {
				res.FoldersCreated++
			}
			folderMap[f.ID] = fid
			progressed = true
		}
		if !progressed {
			// Cycle in input folders: break cycle by placing remaining at root.
			for _, f := range next {
				fid, created, err := ensureFolderTx(tx, f.Name, "", now)
				if err != nil {
					return nil, err
				}
				if created {
					res.FoldersCreated++
				}
				folderMap[f.ID] = fid
			}
			break
		}
		remaining = next
	}

	for _, sn := range bundle.Snippets {
		newID := uuid.NewString()
		title := strings.TrimSpace(sn.Title)
		if title == "" {
			title = "Imported Snippet"
		}
		var folderVal any
		if sn.FolderID != "" {
			if mapped, ok := folderMap[sn.FolderID]; ok && mapped != "" {
				folderVal = mapped
			}
		}
		favInt := 0
		if sn.IsFavorite {
			favInt = 1
		}

		if _, err := tx.Exec(`
			INSERT INTO snippets (id, folder_id, title, description, is_favorite, is_deleted, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, 0, ?, ?)
		`, newID, folderVal, title, sn.Description, favInt, now, now); err != nil {
			return nil, err
		}

		frags := make([]FragmentInput, 0, len(sn.Fragments))
		for _, f := range sn.Fragments {
			frags = append(frags, FragmentInput{
				Label:    f.Label,
				Language: f.Language,
				Content:  f.Content,
			})
		}
		if len(frags) == 0 {
			frags = []FragmentInput{{Label: "main", Language: "text", Content: ""}}
		}
		if err := replaceFragmentsTx(tx, newID, frags, now); err != nil {
			return nil, err
		}

		for _, t := range sn.Tags {
			name := strings.TrimSpace(t.Name)
			if name == "" {
				continue
			}
			tid, created, err := ensureTagTx(tx, name)
			if err != nil {
				return nil, err
			}
			if created {
				res.TagsCreated++
			}
			if _, err := tx.Exec(`INSERT OR IGNORE INTO snippet_tags (snippet_id, tag_id) VALUES (?, ?)`, newID, tid); err != nil {
				return nil, err
			}
		}

		if err := syncSnippetFTS(tx, newID); err != nil {
			return nil, err
		}
		res.SnippetsCreated++
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return res, nil
}

// ImportMassCode parses massCode JSON exports (both classic db.json and v6 JSON) and imports them.
func (s *Store) ImportMassCode(data []byte) (*ImportResult, error) {
	var raw struct {
		Folders []struct {
			ID       json.RawMessage `json:"id"`
			Name     string          `json:"name"`
			ParentID json.RawMessage `json:"parentId"`
		} `json:"folders"`
		Tags []struct {
			ID   json.RawMessage `json:"id"`
			Name string          `json:"name"`
		} `json:"tags"`
		Snippets []struct {
			Name        string          `json:"name"`
			Title       string          `json:"title"`
			Description string          `json:"description"`
			IsFavorites any             `json:"isFavorites"`
			IsDeleted   any             `json:"isDeleted"`
			FolderID    json.RawMessage `json:"folderId"`
			Folder      *struct {
				ID   json.RawMessage `json:"id"`
				Name string          `json:"name"`
			} `json:"folder"`
			TagsIDs []json.RawMessage `json:"tagsIds"`
			Tags    []json.RawMessage `json:"tags"`
			Content []struct {
				Label    string `json:"label"`
				Language string `json:"language"`
				Value    string `json:"value"`
			} `json:"content"`
			Contents []struct {
				Label    string `json:"label"`
				Language string `json:"language"`
				Value    string `json:"value"`
			} `json:"contents"`
		} `json:"snippets"`
	}

	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, ErrInvalidInput
	}

	tagNameByID := make(map[string]string)
	for _, t := range raw.Tags {
		id := rawIDString(t.ID)
		if id != "" && t.Name != "" {
			tagNameByID[id] = t.Name
		}
	}

	bundle := &ExportBundle{
		Version:    1,
		ExportedAt: nowISO(),
	}

	for _, f := range raw.Folders {
		id := rawIDString(f.ID)
		if id == "" || strings.TrimSpace(f.Name) == "" {
			continue
		}
		bundle.Folders = append(bundle.Folders, Folder{
			ID:       id,
			ParentID: rawIDString(f.ParentID),
			Name:     f.Name,
		})
	}

	for _, sn := range raw.Snippets {
		if isTruthy(sn.IsDeleted) {
			continue
		}
		title := strings.TrimSpace(sn.Name)
		if title == "" {
			title = strings.TrimSpace(sn.Title)
		}
		if title == "" {
			title = "Imported massCode Snippet"
		}

		fid := rawIDString(sn.FolderID)
		if fid == "" && sn.Folder != nil {
			fid = rawIDString(sn.Folder.ID)
		}

		var tags []Tag
		seenTag := make(map[string]bool)
		addTag := func(name string) {
			name = strings.TrimSpace(name)
			if name == "" || seenTag[strings.ToLower(name)] {
				return
			}
			seenTag[strings.ToLower(name)] = true
			tags = append(tags, Tag{Name: name})
		}

		for _, tidRaw := range sn.TagsIDs {
			if name, ok := tagNameByID[rawIDString(tidRaw)]; ok {
				addTag(name)
			}
		}
		for _, tRaw := range sn.Tags {
			// Tag element can be a string/number ID, or an object {id, name}.
			var obj struct {
				Name string `json:"name"`
			}
			if json.Unmarshal(tRaw, &obj) == nil && obj.Name != "" {
				addTag(obj.Name)
			} else if name, ok := tagNameByID[rawIDString(tRaw)]; ok {
				addTag(name)
			} else if s := rawIDString(tRaw); s != "" {
				addTag(s)
			}
		}

		var frags []Fragment
		srcContent := sn.Content
		if len(srcContent) == 0 {
			srcContent = sn.Contents
		}
		for _, c := range srcContent {
			frags = append(frags, Fragment{
				Label:    c.Label,
				Language: c.Language,
				Content:  c.Value,
			})
		}

		bundle.Snippets = append(bundle.Snippets, Snippet{
			FolderID:    fid,
			Title:       title,
			Description: sn.Description,
			IsFavorite:  isTruthy(sn.IsFavorites),
			Tags:        tags,
			Fragments:   frags,
		})
	}

	return s.ImportJSON(bundle)
}

func ensureFolderTx(tx *sql.Tx, name, parentID, now string) (string, bool, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "Imported Folder"
	}
	var id string
	var err error
	if parentID == "" {
		err = tx.QueryRow(`SELECT id FROM folders WHERE parent_id IS NULL AND LOWER(name) = LOWER(?)`, name).Scan(&id)
	} else {
		err = tx.QueryRow(`SELECT id FROM folders WHERE parent_id = ? AND LOWER(name) = LOWER(?)`, parentID, name).Scan(&id)
	}
	if err == nil {
		return id, false, nil
	}
	if err != sql.ErrNoRows {
		return "", false, err
	}

	id = uuid.NewString()
	var parentVal any
	if parentID != "" {
		parentVal = parentID
	}
	if _, err := tx.Exec(`
		INSERT INTO folders (id, parent_id, name, sort_order, created_at, updated_at)
		VALUES (?, ?, ?, 0, ?, ?)
	`, id, parentVal, name, now, now); err != nil {
		return "", false, err
	}
	return id, true, nil
}

func rawIDString(raw json.RawMessage) string {
	s := strings.TrimSpace(string(raw))
	if s == "" || s == "null" {
		return ""
	}
	var str string
	if json.Unmarshal(raw, &str) == nil {
		return strings.TrimSpace(str)
	}
	var num json.Number
	if json.Unmarshal(raw, &num) == nil {
		return num.String()
	}
	return ""
}

func isTruthy(v any) bool {
	switch val := v.(type) {
	case bool:
		return val
	case float64:
		return val != 0
	case int:
		return val != 0
	default:
		return false
	}
}

func sanitizeFilename(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return "untitled"
	}
	replacer := strings.NewReplacer("/", "-", "\\", "-", ":", "-", "*", "-", "?", "", "\"", "", "<", "", ">", "", "|", "-")
	name = replacer.Replace(name)
	name = strings.Trim(name, ". ")
	if name == "" {
		return "untitled"
	}
	return name
}

func ensureExt(name, lang string) string {
	if path.Ext(name) != "" {
		return name
	}
	extMap := map[string]string{
		"sql":        ".sql",
		"python":     ".py",
		"py":         ".py",
		"markdown":   ".md",
		"md":         ".md",
		"json":       ".json",
		"javascript": ".js",
		"js":         ".js",
		"typescript": ".ts",
		"ts":         ".ts",
		"bash":       ".sh",
		"sh":         ".sh",
		"yaml":       ".yaml",
		"yml":        ".yml",
	}
	if ext, ok := extMap[strings.ToLower(lang)]; ok {
		return name + ext
	}
	return name + ".txt"
}
