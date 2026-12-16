package db

import (
	"database/sql"
	"strings"
)

type parsedQuery struct {
	FTSExpr  string
	Language string
	Tag      string
	Folder   string
	Favorite *bool
}

// syncSnippetFTS rebuilds the FTS5 index row for a single snippet inside tx.
func syncSnippetFTS(tx *sql.Tx, snippetID string) error {
	if _, err := tx.Exec(`DELETE FROM snippets_fts WHERE snippet_id = ?`, snippetID); err != nil {
		return err
	}

	var title, description, folderName string
	err := tx.QueryRow(`
		SELECT s.title, s.description, COALESCE(f.name, '')
		FROM snippets s
		LEFT JOIN folders f ON f.id = s.folder_id
		WHERE s.id = ?
	`, snippetID).Scan(&title, &description, &folderName)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}

	// Collect tag names.
	tagRows, err := tx.Query(`
		SELECT t.name
		FROM tags t
		JOIN snippet_tags st ON st.tag_id = t.id
		WHERE st.snippet_id = ?
		ORDER BY t.name
	`, snippetID)
	if err != nil {
		return err
	}
	var tagNames []string
	for tagRows.Next() {
		var name string
		if err := tagRows.Scan(&name); err != nil {
			_ = tagRows.Close()
			return err
		}
		tagNames = append(tagNames, name)
	}
	if err := tagRows.Close(); err != nil {
		return err
	}

	// Collect fragment labels + content.
	fragRows, err := tx.Query(`
		SELECT label, language, content
		FROM fragments
		WHERE snippet_id = ?
		ORDER BY sort_order ASC
	`, snippetID)
	if err != nil {
		return err
	}
	var contentParts []string
	for fragRows.Next() {
		var label, lang, content string
		if err := fragRows.Scan(&label, &lang, &content); err != nil {
			_ = fragRows.Close()
			return err
		}
		contentParts = append(contentParts, label, lang, content)
	}
	if err := fragRows.Close(); err != nil {
		return err
	}

	_, err = tx.Exec(`
		INSERT INTO snippets_fts (snippet_id, title, description, tags, folder, content)
		VALUES (?, ?, ?, ?, ?, ?)
	`, snippetID, title, description, strings.Join(tagNames, " "), folderName, strings.Join(contentParts, "\n"))
	return err
}

// syncFolderSnippetsFTS refreshes FTS5 rows for all snippets in the given folder.
func syncFolderSnippetsFTS(tx *sql.Tx, folderID string) error {
	rows, err := tx.Query(`SELECT id FROM snippets WHERE folder_id = ?`, folderID)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := syncSnippetFTS(tx, id); err != nil {
			return err
		}
	}
	return nil
}

// parseSearchQuery extracts inline operators (lang:, tag:, folder:, is:fav)
// and converts remaining terms into a safe FTS5 prefix query.
func parseSearchQuery(raw string) parsedQuery {
	var pq parsedQuery
	tokens := splitSearchTokens(raw)
	var terms []string

	for _, tok := range tokens {
		lower := strings.ToLower(tok)
		switch {
		case strings.HasPrefix(lower, "lang:") && len(tok) > 5:
			pq.Language = strings.TrimSpace(tok[5:])
		case strings.HasPrefix(lower, "tag:") && len(tok) > 4:
			pq.Tag = strings.TrimSpace(tok[4:])
		case strings.HasPrefix(lower, "folder:") && len(tok) > 7:
			pq.Folder = strings.TrimSpace(tok[7:])
		case lower == "is:fav" || lower == "is:favorite":
			b := true
			pq.Favorite = &b
		default:
			cleaned := sanitizeFTSToken(tok)
			if cleaned != "" {
				terms = append(terms, `"`+cleaned+`"*`)
			}
		}
	}

	if len(terms) > 0 {
		pq.FTSExpr = strings.Join(terms, " AND ")
	}
	return pq
}

func splitSearchTokens(raw string) []string {
	var tokens []string
	var cur strings.Builder
	inQuote := false

	for _, r := range raw {
		switch r {
		case '"':
			inQuote = !inQuote
		case ' ', '\t', '\n', '\r':
			if inQuote {
				cur.WriteRune(r)
			} else if cur.Len() > 0 {
				tokens = append(tokens, cur.String())
				cur.Reset()
			}
		default:
			cur.WriteRune(r)
		}
	}
	if cur.Len() > 0 {
		tokens = append(tokens, cur.String())
	}
	return tokens
}

func sanitizeFTSToken(tok string) string {
	tok = strings.TrimSpace(tok)
	if tok == "" {
		return ""
	}
	// Strip characters that can confuse FTS5 even inside quotes or are pure punctuation.
	tok = strings.ReplaceAll(tok, `"`, "")
	tok = strings.Trim(tok, "*():^")
	return tok
}
