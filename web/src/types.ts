export interface Folder {
  id: string
  parentId?: string
  name: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface Fragment {
  id: string
  snippetId: string
  label: string
  language: string
  content: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface Tag {
  id: string
  name: string
  color?: string
  snippetCount?: number
}

export interface Snippet {
  id: string
  folderId?: string
  title: string
  description: string
  isFavorite: boolean
  isDeleted: boolean
  fragments: Fragment[]
  tags: Tag[]
  createdAt: string
  updatedAt: string
}

export interface FragmentInput {
  id?: string
  label: string
  language: string
  content: string
}

export interface SnippetCreateInput {
  folderId?: string
  title: string
  description: string
  isFavorite: boolean
  tags: string[]
  fragments: FragmentInput[]
}

export interface SnippetUpdateInput {
  folderId?: string
  title?: string
  description?: string
  isFavorite?: boolean
  tags?: string[]
  fragments?: FragmentInput[]
}

export interface HealthInfo {
  status: string
  dbPath: string
  readOnly: boolean
  snippetCount: number
}

export interface ImportResult {
  foldersCreated: number
  snippetsCreated: number
  tagsCreated: number
}

export type ViewMode =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'uncategorized' }
  | { kind: 'trash' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'tag'; tagName: string }

export const LANGUAGES = [
  { id: 'sql', label: 'SQL' },
  { id: 'python', label: 'Python' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'json', label: 'JSON' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'bash', label: 'Bash' },
  { id: 'yaml', label: 'YAML' },
  { id: 'text', label: 'Plain Text' },
] as const

export const DEFAULT_FONT_SIZE = 13.5
export const MIN_FONT_SIZE = 10
export const MAX_FONT_SIZE = 24
export const FONT_SIZE_STEP = 0.5

/** Clamps a font size to [MIN_FONT_SIZE, MAX_FONT_SIZE] snapped to 0.5px increments. */
export function clampFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_FONT_SIZE
  const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size))
  return Math.round(clamped * 2) / 2
}
