import { useCallback, useEffect, useState } from 'preact/hooks'
import { api } from './api'
import { CommandPalette } from './components/CommandPalette'
import { ConfirmModal, type ConfirmOptions } from './components/ConfirmModal'
import { EditorPane } from './components/EditorPane'
import { ImportExportModal } from './components/ImportExportModal'
import { Sidebar } from './components/Sidebar'
import { SnippetList } from './components/SnippetList'
import {
  clampFontSize,
  DEFAULT_FONT_SIZE,
  type Folder,
  type Snippet,
  type SnippetUpdateInput,
  type Tag,
  type ViewMode,
} from './types'

const STORAGE_KEYS = {
  theme: 'snippet-db-theme',
  fontSize: 'snippet-db-font-size',
  view: 'snippet-db-view',
  selectedId: 'snippet-db-selected-id',
  lang: 'snippet-db-lang',
}

function loadSavedFontSize(): number {
  const raw = localStorage.getItem(STORAGE_KEYS.fontSize)
  if (!raw) return DEFAULT_FONT_SIZE
  const parsed = Number.parseFloat(raw)
  return clampFontSize(parsed)
}

function loadSavedView(): ViewMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.view)
    if (!raw) return { kind: 'all' }
    const parsed = JSON.parse(raw) as ViewMode
    if (parsed && typeof parsed.kind === 'string') {
      return parsed
    }
  } catch {
    // ignore malformed stored view
  }
  return { kind: 'all' }
}

export function App() {
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme)
    return saved ? saved === 'dark' : true
  })
  const [fontSize, setFontSize] = useState<number>(loadSavedFontSize)
  const [readOnly, setReadOnly] = useState(false)
  const [folders, setFolders] = useState<Folder[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [snippets, setSnippets] = useState<Snippet[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.selectedId),
  )
  const [activeSnippet, setActiveSnippet] = useState<Snippet | null>(null)
  const [view, setView] = useState<ViewMode>(loadSavedView)
  const [searchQuery, setSearchQuery] = useState('')
  const [langFilter, setLangFilter] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.lang) ?? '',
  )
  const [loading, setLoading] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [importExportOpen, setImportExportOpen] = useState(false)
  const [confirmOpts, setConfirmOpts] = useState<ConfirmOptions | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 2400)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    if (dark) {
      root.classList.add('dark')
      localStorage.setItem('snippet-db-theme', 'dark')
    } else {
      root.classList.remove('dark')
      localStorage.setItem('snippet-db-theme', 'light')
    }
  }, [dark])

  useEffect(() => {
    document.documentElement.style.setProperty('--editor-font-size', `${fontSize}px`)
    localStorage.setItem(STORAGE_KEYS.fontSize, String(fontSize))
  }, [fontSize])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.view, JSON.stringify(view))
  }, [view])

  useEffect(() => {
    if (selectedId) {
      localStorage.setItem(STORAGE_KEYS.selectedId, selectedId)
    } else {
      localStorage.removeItem(STORAGE_KEYS.selectedId)
    }
  }, [selectedId])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.lang, langFilter)
  }, [langFilter])

  const loadMetadata = useCallback(async () => {
    const [h, f, t] = await Promise.all([api.health(), api.listFolders(), api.listTags()])
    setReadOnly(h.readOnly)
    setFolders(f)
    setTags(t)
    setView((cur) => {
      if (cur.kind === 'folder' && !f.some((folder) => folder.id === cur.folderId)) {
        return { kind: 'all' }
      }
      if (cur.kind === 'tag' && !t.some((tag) => tag.name === cur.tagName)) {
        return { kind: 'all' }
      }
      return cur
    })
  }, [])

  const loadSnippets = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.listSnippets({
        q: searchQuery,
        lang: langFilter,
        folderId:
          view.kind === 'folder'
            ? view.folderId
            : view.kind === 'uncategorized'
              ? 'uncategorized'
              : undefined,
        tag: view.kind === 'tag' ? view.tagName : undefined,
        favorite: view.kind === 'favorites' ? true : undefined,
        deleted: view.kind === 'trash',
      })
      setSnippets(list)
      setSelectedId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev
        return list[0]?.id ?? null
      })
    } catch (e) {
      notify(`Failed to load snippets: ${(e as Error).message}`)
    } finally {
      setLoading(false)
    }
  }, [searchQuery, langFilter, view, notify])

  useEffect(() => {
    void loadMetadata()
  }, [loadMetadata])

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSnippets()
    }, 80)
    return () => window.clearTimeout(t)
  }, [loadSnippets])

  useEffect(() => {
    if (!selectedId) {
      setActiveSnippet(null)
      return
    }
    const found = snippets.find((s) => s.id === selectedId)
    if (found) {
      setActiveSnippet(found)
      return
    }
    void api.getSnippet(selectedId).then(setActiveSnippet).catch(() => setActiveSnippet(null))
  }, [selectedId, snippets])

  const handleCreateSnippet = useCallback(async () => {
    if (readOnly) return
    try {
      const created = await api.createSnippet({
        folderId: view.kind === 'folder' ? view.folderId : '',
        title: 'Untitled Snippet',
        description: '',
        isFavorite: view.kind === 'favorites',
        tags: view.kind === 'tag' ? [view.tagName] : [],
        fragments: [{ label: 'query.sql', language: langFilter || 'sql', content: '' }],
      })
      await loadSnippets()
      await loadMetadata()
      setSelectedId(created.id)
      setActiveSnippet(created)
    } catch (e) {
      notify(`Create failed: ${(e as Error).message}`)
    }
  }, [readOnly, view, langFilter, loadSnippets, loadMetadata, notify])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        void handleCreateSnippet()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleCreateSnippet])

  const handleSaveSnippet = async (id: string, patch: SnippetUpdateInput) => {
    const updated = await api.updateSnippet(id, patch)
    setSnippets((prev) => prev.map((s) => (s.id === id ? updated : s)))
    setActiveSnippet((prev) => (prev?.id === id ? updated : prev))
    await loadMetadata()
  }

  const handleDeleteSnippet = async (id: string, permanent: boolean) => {
    await api.deleteSnippet(id, permanent)
    notify(permanent ? 'Deleted permanently' : 'Moved to Trash')
    await loadSnippets()
    await loadMetadata()
  }

  const handleRestoreSnippet = async (id: string) => {
    await api.restoreSnippet(id)
    notify('Restored from Trash')
    await loadSnippets()
    await loadMetadata()
  }

  return (
    <div class="h-screen w-screen flex flex-col overflow-hidden bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {readOnly && (
        <div class="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1 text-center text-xs text-amber-400">
          Read-Only Mode — editing and importing are disabled
        </div>
      )}

      <div class="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          folders={folders}
          tags={tags}
          view={view}
          dark={dark}
          fontSize={fontSize}
          readOnly={readOnly}
          onSelectView={setView}
          onCreateFolder={async (name, parentId) => {
            await api.createFolder(name, parentId)
            await loadMetadata()
          }}
          onRenameFolder={async (id, name) => {
            await api.updateFolder(id, { name })
            await loadMetadata()
          }}
          onDeleteFolder={async (id) => {
            await api.deleteFolder(id)
            if (view.kind === 'folder' && view.folderId === id) {
              setView({ kind: 'all' })
            }
            await loadMetadata()
            await loadSnippets()
          }}
          onDeleteTag={async (id, name) => {
            await api.deleteTag(id)
            if (view.kind === 'tag' && view.tagName === name) {
              setView({ kind: 'all' })
            }
            notify(`Deleted tag #${name}`)
            await loadMetadata()
            await loadSnippets()
          }}
          onToggleTheme={() => setDark((d) => !d)}
          onFontSizeChange={(size) => setFontSize(clampFontSize(size))}
          onOpenImportExport={() => setImportExportOpen(true)}
          onConfirm={setConfirmOpts}
        />

        <SnippetList
          snippets={snippets}
          selectedId={selectedId}
          searchQuery={searchQuery}
          langFilter={langFilter}
          readOnly={readOnly}
          loading={loading}
          onSearchChange={setSearchQuery}
          onLangFilterChange={setLangFilter}
          onSelectSnippet={setSelectedId}
          onCreateSnippet={() => void handleCreateSnippet()}
          onOpenPalette={() => setPaletteOpen(true)}
        />

        <EditorPane
          snippet={activeSnippet}
          folders={folders}
          dark={dark}
          fontSize={fontSize}
          readOnly={readOnly}
          onSave={handleSaveSnippet}
          onDelete={handleDeleteSnippet}
          onRestore={handleRestoreSnippet}
          onNotify={notify}
          onConfirm={setConfirmOpts}
        />
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelect={(id) => {
          setView({ kind: 'all' })
          setSelectedId(id)
        }}
        onNotify={notify}
      />

      <ImportExportModal
        open={importExportOpen}
        folders={folders}
        tags={tags}
        readOnly={readOnly}
        onClose={() => setImportExportOpen(false)}
        onImported={async () => {
          await loadMetadata()
          await loadSnippets()
        }}
        onNotify={notify}
      />

      <ConfirmModal options={confirmOpts} onClose={() => setConfirmOpts(null)} />

      {toast && (
        <div class="fixed bottom-4 right-4 z-50 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-100 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
