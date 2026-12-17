import { useState } from 'preact/hooks'
import {
  DEFAULT_FONT_SIZE,
  FONT_SIZE_STEP,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  type Folder,
  type Tag,
  type ViewMode,
} from '../types'
import type { ConfirmOptions } from './ConfirmModal'

interface SidebarProps {
  folders: Folder[]
  tags: Tag[]
  view: ViewMode
  dark: boolean
  fontSize: number
  readOnly: boolean
  onSelectView: (view: ViewMode) => void
  onCreateFolder: (name: string, parentId?: string) => Promise<void>
  onRenameFolder: (id: string, name: string) => Promise<void>
  onDeleteFolder: (id: string) => Promise<void>
  onDeleteTag: (id: string, name: string) => Promise<void>
  onToggleTheme: () => void
  onFontSizeChange: (size: number) => void
  onOpenImportExport: () => void
  onConfirm: (opts: ConfirmOptions) => void
}

export function Sidebar({
  folders,
  tags,
  view,
  dark,
  fontSize,
  readOnly,
  onSelectView,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onDeleteTag,
  onToggleTheme,
  onFontSizeChange,
  onOpenImportExport,
  onConfirm,
}: SidebarProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [creatingParent, setCreatingParent] = useState<string | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')

  const childrenMap = new Map<string, Folder[]>()
  for (const f of folders) {
    const pid = f.parentId || ''
    const list = childrenMap.get(pid) ?? []
    list.push(f)
    childrenMap.set(pid, list)
  }

  const submitNewFolder = async (e: Event) => {
    e.preventDefault()
    const name = newFolderName.trim()
    if (!name) return
    await onCreateFolder(name, creatingParent || undefined)
    setNewFolderName('')
    setCreatingParent(null)
  }

  const submitRename = async (e: Event, id: string) => {
    e.preventDefault()
    const name = editingName.trim()
    if (!name) return
    await onRenameFolder(id, name)
    setEditingFolderId(null)
  }

  const renderFolder = (folder: Folder, depth: number) => {
    const children = childrenMap.get(folder.id) ?? []
    const isExpanded = expanded[folder.id] ?? true
    const isActive = view.kind === 'folder' && view.folderId === folder.id

    return (
      <div key={folder.id}>
        <div
          class={`group flex items-center gap-1 rounded-md px-2 py-1 text-sm cursor-pointer ${
            isActive
              ? 'bg-indigo-600/20 text-indigo-400 font-medium'
              : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300'
          }`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => onSelectView({ kind: 'folder', folderId: folder.id })}
        >
          {children.length > 0 ? (
            <button
              type="button"
              class="w-4 text-xs opacity-60 hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation()
                setExpanded((prev) => ({ ...prev, [folder.id]: !isExpanded }))
              }}
            >
              {isExpanded ? '▾' : '▸'}
            </button>
          ) : (
            <span class="w-4 text-xs opacity-40">•</span>
          )}

          {editingFolderId === folder.id ? (
            <form class="flex-1" onSubmit={(e) => submitRename(e, folder.id)}>
              <input
                type="text"
                class="w-full rounded bg-white dark:bg-zinc-900 px-1.5 py-0.5 text-xs border border-indigo-500 outline-none"
                value={editingName}
                autoFocus
                onInput={(e) => setEditingName((e.target as HTMLInputElement).value)}
                onBlur={() => setEditingFolderId(null)}
                onClick={(e) => e.stopPropagation()}
              />
            </form>
          ) : (
            <span class="flex-1 truncate">{folder.name}</span>
          )}

          {!readOnly && editingFolderId !== folder.id && (
            <div class="hidden group-hover:flex items-center gap-1 text-xs">
              <button
                type="button"
                title="New subfolder"
                class="px-1 opacity-70 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation()
                  setCreatingParent(folder.id)
                  setNewFolderName('')
                }}
              >
                +
              </button>
              <button
                type="button"
                title="Rename folder"
                class="px-1 opacity-70 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation()
                  setEditingFolderId(folder.id)
                  setEditingName(folder.name)
                }}
              >
                ✎
              </button>
              <button
                type="button"
                title="Delete folder"
                class="px-1 opacity-70 hover:text-red-400 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation()
                  onConfirm({
                    title: 'Delete Folder',
                    message: `Delete folder "${folder.name}"? Snippets inside will become Uncategorized.`,
                    confirmLabel: 'Delete Folder',
                    onConfirm: () => onDeleteFolder(folder.id),
                  })
                }}
              >
                ×
              </button>
            </div>
          )}
        </div>
        {isExpanded && children.map((ch) => renderFolder(ch, depth + 1))}
      </div>
    )
  }

  const navBtn = (label: string, active: boolean, onClick: () => void, icon: string) => (
    <button
      type="button"
      onClick={onClick}
      class={`w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-left transition-colors ${
        active
          ? 'bg-indigo-600/20 text-indigo-400 font-medium'
          : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'
      }`}
    >
      <span class="w-4 text-center text-xs">{icon}</span>
      <span class="truncate">{label}</span>
    </button>
  )

  return (
    <aside class="w-56 shrink-0 flex flex-col border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 select-none">
      <div class="px-3 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="inline-flex h-6 w-6 items-center justify-center rounded bg-indigo-600 text-xs font-bold text-white">
            S
          </span>
          <span class="font-semibold text-sm tracking-tight text-zinc-900 dark:text-zinc-100">
            Snippet DB
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          title="Toggle dark/light theme"
          class="rounded p-1 text-xs text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800"
        >
          {dark ? '☀' : '☾'}
        </button>
      </div>

      <div class="flex-1 overflow-y-auto px-2 py-2 space-y-4">
        <div class="space-y-0.5">
          {navBtn('All Snippets', view.kind === 'all', () => onSelectView({ kind: 'all' }), '▤')}
          {navBtn('Favorites', view.kind === 'favorites', () => onSelectView({ kind: 'favorites' }), '★')}
          {navBtn('Uncategorized', view.kind === 'uncategorized', () => onSelectView({ kind: 'uncategorized' }), '◫')}
          {navBtn('Trash', view.kind === 'trash', () => onSelectView({ kind: 'trash' }), '🗑')}
        </div>

        <div>
          <div class="px-2 mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <span>Folders</span>
            {!readOnly && (
              <button
                type="button"
                title="New folder"
                onClick={() => {
                  setCreatingParent('')
                  setNewFolderName('')
                }}
                class="text-sm leading-none hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                +
              </button>
            )}
          </div>

          {creatingParent !== null && (
            <form onSubmit={submitNewFolder} class="px-2 mb-1.5 flex gap-1">
              <input
                type="text"
                placeholder={creatingParent ? 'Subfolder name...' : 'Folder name...'}
                value={newFolderName}
                autoFocus
                onInput={(e) => setNewFolderName((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setCreatingParent(null)
                }}
                class="w-full rounded border border-indigo-500 bg-white dark:bg-zinc-950 px-2 py-1 text-xs outline-none"
              />
            </form>
          )}

          <div class="space-y-0.5">
            {(childrenMap.get('') ?? []).map((f) => renderFolder(f, 0))}
          </div>
        </div>

        <div>
          <div class="px-2 mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Tags
          </div>
          {tags.length === 0 ? (
            <p class="px-2 text-xs text-zinc-500">No tags yet</p>
          ) : (
            <div class="space-y-0.5">
              {tags.map((t) => {
                const active = view.kind === 'tag' && view.tagName === t.name
                return (
                  <div
                    key={t.id}
                    onClick={() => onSelectView({ kind: 'tag', tagName: t.name })}
                    class={`group w-full flex items-center justify-between gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer transition-colors ${
                      active
                        ? 'bg-indigo-600/20 text-indigo-400 font-medium'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'
                    }`}
                  >
                    <span class="truncate flex-1">#{t.name}</span>
                    <span class={`text-[10px] opacity-60 ${!readOnly ? 'group-hover:hidden' : ''}`}>
                      {t.snippetCount ?? 0}
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        title={`Delete tag #${t.name}`}
                        class="hidden group-hover:inline-block px-1 opacity-70 hover:text-red-400 hover:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation()
                          onConfirm({
                            title: 'Delete Tag',
                            message: `Delete tag "#${t.name}" from all snippets?`,
                            confirmLabel: 'Delete Tag',
                            onConfirm: () => onDeleteTag(t.id, t.name),
                          })
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div class="p-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
        <div class="flex items-center justify-between px-1">
          <span class="text-xs text-zinc-500 dark:text-zinc-400">Font size</span>
          <div class="flex items-center gap-1">
            <button
              type="button"
              title="Decrease font size"
              aria-label="Decrease font size"
              disabled={fontSize <= MIN_FONT_SIZE}
              onClick={() => onFontSizeChange(fontSize - FONT_SIZE_STEP)}
              class="rounded border border-zinc-300 dark:border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:pointer-events-none"
            >
              −
            </button>
            <button
              type="button"
              title="Reset font size to default"
              onClick={() => onFontSizeChange(DEFAULT_FONT_SIZE)}
              class="min-w-[3.25rem] rounded px-1 py-0.5 text-center text-xs font-mono text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
            >
              {fontSize}px
            </button>
            <button
              type="button"
              title="Increase font size"
              aria-label="Increase font size"
              disabled={fontSize >= MAX_FONT_SIZE}
              onClick={() => onFontSizeChange(fontSize + FONT_SIZE_STEP)}
              class="rounded border border-zinc-300 dark:border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:pointer-events-none"
            >
              +
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenImportExport}
          class="w-full rounded-md border border-zinc-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
        >
          Import / Export
        </button>
      </div>
    </aside>
  )
}
