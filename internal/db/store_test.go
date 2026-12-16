package db_test

import (
	"archive/zip"
	"bytes"
	"path/filepath"
	"testing"

	"snippet-db/internal/db"
)

func openTestStore(t *testing.T) *db.Store {
	t.Helper()
	p := filepath.Join(t.TempDir(), "test.db")
	s, err := db.Open(p)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func TestFolderAndSnippetCRUDAndFTS(t *testing.T) {
	s := openTestStore(t)

	root, err := s.CreateFolder("Analytics", "")
	if err != nil {
		t.Fatalf("CreateFolder root: %v", err)
	}
	child, err := s.CreateFolder("Postgres", root.ID)
	if err != nil {
		t.Fatalf("CreateFolder child: %v", err)
	}

	// Prevent reparenting cycle.
	if _, err := s.UpdateFolder(root.ID, nil, &child.ID, nil); err == nil {
		t.Fatalf("expected error on folder cycle")
	}

	sn, err := s.CreateSnippet(db.SnippetCreateInput{
		FolderID:    child.ID,
		Title:       "Active Sessions Query",
		Description: "Find long running queries in pg_stat_activity",
		IsFavorite:  true,
		Tags:        []string{"postgres", "monitoring"},
		Fragments: []db.FragmentInput{
			{Label: "query.sql", Language: "sql", Content: "SELECT pid, now() - query_start AS duration, query FROM pg_stat_activity WHERE state = 'active';"},
			{Label: "check.py", Language: "python", Content: "import psycopg2\nprint('checking pg_stat_activity')"},
		},
	})
	if err != nil {
		t.Fatalf("CreateSnippet: %v", err)
	}
	if len(sn.Fragments) != 2 || len(sn.Tags) != 2 {
		t.Fatalf("expected 2 fragments and 2 tags, got %d frags, %d tags", len(sn.Fragments), len(sn.Tags))
	}

	// FTS5 search by identifier with underscore and prefix + operator.
	res, err := s.ListSnippets(db.SearchParams{Query: "lang:sql tag:monitoring pg_stat"})
	if err != nil {
		t.Fatalf("ListSnippets FTS: %v", err)
	}
	if len(res) != 1 || res[0].ID != sn.ID {
		t.Fatalf("expected 1 match for FTS query, got %d", len(res))
	}

	// FTS5 search with is:fav and python.
	res, err = s.ListSnippets(db.SearchParams{Query: "is:fav lang:python psycopg2"})
	if err != nil {
		t.Fatalf("ListSnippets python: %v", err)
	}
	if len(res) != 1 {
		t.Fatalf("expected 1 match for python FTS, got %d", len(res))
	}

	// Soft delete & restore.
	if err := s.DeleteSnippet(sn.ID, false); err != nil {
		t.Fatalf("soft delete: %v", err)
	}
	active, err := s.ListSnippets(db.SearchParams{})
	if err != nil || len(active) != 0 {
		t.Fatalf("expected 0 active snippets after soft delete, got %d (err=%v)", len(active), err)
	}
	trashed, err := s.ListSnippets(db.SearchParams{Deleted: true})
	if err != nil || len(trashed) != 1 {
		t.Fatalf("expected 1 trashed snippet, got %d (err=%v)", len(trashed), err)
	}
	if err := s.RestoreSnippet(sn.ID); err != nil {
		t.Fatalf("restore: %v", err)
	}
	active, _ = s.ListSnippets(db.SearchParams{})
	if len(active) != 1 {
		t.Fatalf("expected 1 active snippet after restore, got %d", len(active))
	}
}

func TestExportImportAndMassCode(t *testing.T) {
	s := openTestStore(t)

	f, _ := s.CreateFolder("ETL", "")
	_, err := s.CreateSnippet(db.SnippetCreateInput{
		FolderID: f.ID,
		Title:    "Dataframe Merge",
		Tags:     []string{"pandas"},
		Fragments: []db.FragmentInput{
			{Label: "merge.py", Language: "python", Content: "df = df1.merge(df2, on='id')"},
		},
	})
	if err != nil {
		t.Fatalf("CreateSnippet: %v", err)
	}

	// Backup DB via VACUUM INTO.
	backupPath := filepath.Join(t.TempDir(), "backup.db")
	if err := s.BackupDB(backupPath); err != nil {
		t.Fatalf("BackupDB: %v", err)
	}
	sBackup, err := db.Open(backupPath)
	if err != nil {
		t.Fatalf("open backup: %v", err)
	}
	defer sBackup.Close()
	cnt, err := sBackup.HealthStats()
	if err != nil || cnt != 1 {
		t.Fatalf("expected 1 snippet in backup, got %d (err=%v)", cnt, err)
	}

	// Export JSON & re-import into fresh store.
	bundle, err := s.ExportJSON(f.ID, "")
	if err != nil {
		t.Fatalf("ExportJSON: %v", err)
	}
	if len(bundle.Snippets) != 1 || len(bundle.Folders) != 1 {
		t.Fatalf("unexpected bundle counts: folders=%d snippets=%d", len(bundle.Folders), len(bundle.Snippets))
	}

	// Export ZIP.
	var zipBuf bytes.Buffer
	if err := s.ExportZIP(&zipBuf, "", ""); err != nil {
		t.Fatalf("ExportZIP: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(zipBuf.Bytes()), int64(zipBuf.Len()))
	if err != nil {
		t.Fatalf("zip.NewReader: %v", err)
	}
	if len(zr.File) < 2 {
		t.Fatalf("expected at least 2 files in zip, got %d", len(zr.File))
	}

	// Import into second store + test massCode import.
	s2 := openTestStore(t)
	impRes, err := s2.ImportJSON(bundle)
	if err != nil {
		t.Fatalf("ImportJSON: %v", err)
	}
	if impRes.SnippetsCreated != 1 || impRes.FoldersCreated != 1 {
		t.Fatalf("unexpected ImportJSON result: %+v", impRes)
	}

	massCodeJSON := []byte(`{
		"folders": [{"id": 1, "name": "SQL Utils", "parentId": null}],
		"tags": [{"id": 10, "name": "sql"}],
		"snippets": [{
			"name": "Table Sizes",
			"folderId": 1,
			"tagsIds": [10],
			"isFavorites": 1,
			"content": [{"label": "sizes.sql", "language": "sql", "value": "SELECT pg_size_pretty(pg_total_relation_size('users'));"}]
		}]
	}`)
	mcRes, err := s2.ImportMassCode(massCodeJSON)
	if err != nil {
		t.Fatalf("ImportMassCode: %v", err)
	}
	if mcRes.SnippetsCreated != 1 || mcRes.FoldersCreated != 1 {
		t.Fatalf("unexpected ImportMassCode result: %+v", mcRes)
	}
}
