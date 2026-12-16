import { useState } from 'preact/hooks'
import { api } from '../api'
import type { Folder, Tag } from '../types'

interface ImportExportModalProps {
  open: boolean
  folders: Folder[]
  tags: Tag[]
  readOnly: boolean
  onClose: () => void
  onImported: () => Promise<void>
  onNotify: (msg: string) => void
}

export function ImportExportModal({
  open,
  folders,
  tags,
  readOnly,
  onClose,
  onImported,
  onNotify,
}: ImportExportModalProps) {
  const [exportFolderId, setExportFolderId] = useState('')
  const [exportTag, setExportTag] = useState('')
  const [importing, setImporting] = useState(false)

  if (!open) return null

  const buildQuery = () => {
    const sp = new URLSearchParams()
    if (exportFolderId) sp.set('folder_id', exportFolderId)
    if (exportTag) sp.set('tag', exportTag)
    const qs = sp.toString()
    return qs ? `?${qs}` : ''
  }

  const handleFileImport = async (mode: 'json' | 'masscode', file: File | undefined) => {
    if (!file) return
    setImporting(true)
    try {
      const text = await file.text()
      const res = mode === 'json' ? await api.importJSON(text) : await api.importMassCode(text)
      onNotify(
        `Imported ${res.snippetsCreated} snippets, ${res.foldersCreated} folders, ${res.tagsCreated} tags`,
      )
      await onImported()
      onClose()
    } catch (e) {
      onNotify(`Import failed: ${(e as Error).message}`)
    } finally {
      setImporting(false)
    }
  }

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        class="w-full max-w-lg rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl space-y-5 text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">Portability — Import & Export</h2>
          <button type="button" onClick={onClose} class="text-zinc-400 hover:text-white text-sm">
            ×
          </button>
        </div>

        {/* Export Section */}
        <div class="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-zinc-400">Export / Share</h3>

          <div class="grid grid-cols-2 gap-2">
            <select
              value={exportFolderId}
              onChange={(e) => setExportFolderId((e.target as HTMLSelectElement).value)}
              class="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs outline-none"
            >
              <option value="">All Folders</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  Folder: {f.name}
                </option>
              ))}
            </select>

            <select
              value={exportTag}
              onChange={(e) => setExportTag((e.target as HTMLSelectElement).value)}
              class="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs outline-none"
            >
              <option value="">All Tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.name}>
                  Tag: #{t.name}
                </option>
              ))}
            </select>
          </div>

          <div class="flex flex-wrap gap-2">
            <a
              href={`/api/v1/export/json${buildQuery()}`}
              download="snippets-export.json"
              class="rounded bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              Export JSON Bundle
            </a>
            <a
              href={`/api/v1/export/zip${buildQuery()}`}
              download="snippets-export.zip"
              class="rounded border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Export ZIP (.sql/.py/.md)
            </a>
            <a
              href="/api/v1/export/db"
              download="snippets.db"
              class="rounded border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Backup Full .db
            </a>
          </div>
        </div>

        {/* Import Section */}
        {!readOnly && (
          <div class="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-zinc-400">Import</h3>
            <p class="text-[11px] text-zinc-400">
              Imported snippets receive new IDs and never overwrite your existing snippets.
            </p>
            <div class="flex flex-wrap gap-2">
              <label class="cursor-pointer rounded border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                {importing ? 'Importing...' : 'Import Snippet DB JSON'}
                <input
                  type="file"
                  accept=".json,application/json"
                  class="hidden"
                  disabled={importing}
                  onChange={(e) => {
                    const input = e.target as HTMLInputElement
                    void handleFileImport('json', input.files?.[0])
                    input.value = ''
                  }}
                />
              </label>
              <label class="cursor-pointer rounded border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                {importing ? 'Importing...' : 'Import massCode JSON'}
                <input
                  type="file"
                  accept=".json,application/json"
                  class="hidden"
                  disabled={importing}
                  onChange={(e) => {
                    const input = e.target as HTMLInputElement
                    void handleFileImport('masscode', input.files?.[0])
                    input.value = ''
                  }}
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
