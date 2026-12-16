package db

// Folder represents a hierarchical folder for organizing snippets.
type Folder struct {
	ID        string `json:"id"`
	ParentID  string `json:"parentId,omitempty"`
	Name      string `json:"name"`
	SortOrder int    `json:"sortOrder"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

// Fragment represents a single code/markdown tab within a snippet.
type Fragment struct {
	ID        string `json:"id"`
	SnippetID string `json:"snippetId"`
	Label     string `json:"label"`
	Language  string `json:"language"`
	Content   string `json:"content"`
	SortOrder int    `json:"sortOrder"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

// Tag represents a label that can be attached to snippets.
type Tag struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Color        string `json:"color,omitempty"`
	SnippetCount int    `json:"snippetCount,omitempty"`
}

// Snippet represents a full snippet with its fragments and tags.
type Snippet struct {
	ID          string     `json:"id"`
	FolderID    string     `json:"folderId,omitempty"`
	Title       string     `json:"title"`
	Description string     `json:"description"`
	IsFavorite  bool       `json:"isFavorite"`
	IsDeleted   bool       `json:"isDeleted"`
	Fragments   []Fragment `json:"fragments"`
	Tags        []Tag      `json:"tags"`
	CreatedAt   string     `json:"createdAt"`
	UpdatedAt   string     `json:"updatedAt"`
}

// SearchParams defines filters and full-text query options for listing snippets.
type SearchParams struct {
	Query    string
	FolderID string
	Tag      string
	Language string
	Favorite *bool
	Deleted  bool
}

// FragmentInput represents fragment fields when creating or updating a snippet.
type FragmentInput struct {
	ID       string `json:"id,omitempty"`
	Label    string `json:"label"`
	Language string `json:"language"`
	Content  string `json:"content"`
}

// SnippetCreateInput holds fields to create a new snippet.
type SnippetCreateInput struct {
	FolderID    string          `json:"folderId,omitempty"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	IsFavorite  bool            `json:"isFavorite"`
	Tags        []string        `json:"tags"`
	Fragments   []FragmentInput `json:"fragments"`
}

// SnippetUpdateInput holds optional fields to update an existing snippet.
type SnippetUpdateInput struct {
	FolderID    *string          `json:"folderId,omitempty"`
	Title       *string          `json:"title,omitempty"`
	Description *string          `json:"description,omitempty"`
	IsFavorite  *bool            `json:"isFavorite,omitempty"`
	Tags        *[]string        `json:"tags,omitempty"`
	Fragments   *[]FragmentInput `json:"fragments,omitempty"`
}

// ExportBundle is the portable JSON format for sharing or backing up snippets.
type ExportBundle struct {
	Version    int       `json:"version"`
	ExportedAt string    `json:"exportedAt"`
	Folders    []Folder  `json:"folders"`
	Snippets   []Snippet `json:"snippets"`
}

// ImportResult reports counts of imported items.
type ImportResult struct {
	FoldersCreated  int `json:"foldersCreated"`
	SnippetsCreated int `json:"snippetsCreated"`
	TagsCreated     int `json:"tagsCreated"`
}
