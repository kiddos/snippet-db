import { useEffect, useRef, useState } from 'preact/hooks'
import { format as formatSQL } from 'sql-formatter'
import type { Folder, FragmentInput, Snippet, SnippetUpdateInput } from '../types'
import { LANGUAGES } from '../types'
import { CodeEditor } from './CodeEditor'
import type { ConfirmOptions } from './ConfirmModal'

interface EditorPaneProps {
  snippet: Snippet | null
  folders: Folder[]
  dark: boolean
  fontSize?: number
  readOnly: boolean
  onSave: (id: string, patch: SnippetUpdateInput) => Promise<void>
  onDelete: (id: string, permanent: boolean) => Promise<void>
  onRestore: (id: string) => Promise<void>
  onNotify: (msg: string) => void
  onConfirm: (opts: ConfirmOptions) => void
}

function extractPlaceholders(text: string): string[] {
  const re = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g
  const seen = new Set<string>()
  const result: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (!seen.has(m[1])) {
      seen.add(m[1])
      result.push(m[1])
    }
  }
  return result
}

export function EditorPane({
  snippet,
  folders,
  dark,
  fontSize,
  readOnly,
  onSave,
  onDelete,
  onRestore,
  onNotify,
  onConfirm,
}: EditorPaneProps) {
  const [title, setTitle] = useState('')
  const [folderId, setFolderId] = useState('')
  const [description, setDescription] = useState('')
  const [showDesc, setShowDesc] = useState(false)
  const [isFavorite, setIsFavorite] = useState(false)
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [fragments, setFragments] = useState<FragmentInput[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  const [renamingIdx, setRenamingIdx] = useState<number | null>(null)
  const [savingState, setSavingState] = useState<'saved' | 'saving' | 'dirty'>('saved')

  // Variable placeholder fill-in modal state
  const [varModal, setVarModal] = useState<{ vars: string[]; values: Record<string, string> } | null>(null)

  const saveTimer = useRef<number | null>(null)
  const loadedSnippetId = useRef<string | null>(null)

  useEffect(() => {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    if (!snippet) {
      loadedSnippetId.current = null
      return
    }
    loadedSnippetId.current = snippet.id
    setTitle(snippet.title)
    setFolderId(snippet.folderId || '')
    setDescription(snippet.description || '')
    setShowDesc(Boolean(snippet.description))
    setIsFavorite(snippet.isFavorite)
    setTags(snippet.tags.map((t) => t.name))
    setFragments(
      snippet.fragments.length > 0
        ? snippet.fragments.map((f) => ({
            id: f.id,
            label: f.label,
            language: f.language,
            content: f.content,
          }))
        : [{ label: 'query.sql', language: 'sql', content: '' }],
    )
    const savedIdx = (() => {
      try {
        const raw = localStorage.getItem('snippet-db-active-tab')
        if (!raw) return 0
        const parsed = JSON.parse(raw) as { snippetId?: string; index?: number }
        if (parsed.snippetId === snippet.id && typeof parsed.index === 'number') {
          return Math.max(0, Math.min(parsed.index, Math.max(0, snippet.fragments.length - 1)))
        }
      } catch {
        // ignore
      }
      return 0
    })()
    setActiveIdx(savedIdx)
    setRenamingIdx(null)
    setSavingState('saved')
  }, [snippet?.id])

  useEffect(() => {
    if (!snippet) return
    localStorage.setItem(
      'snippet-db-active-tab',
      JSON.stringify({ snippetId: snippet.id, index: activeIdx }),
    )
  }, [snippet?.id, activeIdx])

  useEffect(() => {
    if (!snippet) return
    setTags(snippet.tags.map((t) => t.name))
  }, [snippet?.id, snippet?.tags])

  const scheduleSave = (patch: SnippetUpdateInput) => {
    if (!snippet || readOnly) return
    const targetId = snippet.id
    setSavingState('dirty')
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(async () => {
      if (loadedSnippetId.current !== targetId) return
      setSavingState('saving')
      try {
        await onSave(targetId, patch)
        setSavingState('saved')
      } catch (e) {
        setSavingState('dirty')
        onNotify(`Save failed: ${(e as Error).message}`)
      }
    }, 400)
  }

  const flushSaveNow = async () => {
    if (!snippet || readOnly) return
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    setSavingState('saving')
    try {
      await onSave(snippet.id, {
        title: title.trim() || 'Untitled Snippet',
        folderId,
        description,
        isFavorite,
        tags,
        fragments,
      })
      setSavingState('saved')
      onNotify('Saved')
    } catch (e) {
      setSavingState('dirty')
      onNotify(`Save failed: ${(e as Error).message}`)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void flushSaveNow()
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        handleCopyClick()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!snippet) {
    return (
      <main class="flex-1 flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-400 text-sm">
        Select a snippet or press <kbd class="mx-1 rounded border border-zinc-700 px-1.5 py-0.5 text-xs">⌘K</kbd> to search
      </main>
    )
  }

  const activeFrag = fragments[activeIdx] ?? fragments[0]

  const updateActiveFrag = (partial: Partial<FragmentInput>) => {
    const next = fragments.map((f, i) => (i === activeIdx ? { ...f, ...partial } : f))
    setFragments(next)
    scheduleSave({
      title: title.trim() || 'Untitled Snippet',
      folderId,
      description,
      isFavorite,
      tags,
      fragments: next,
    })
  }

  const addFragment = () => {
    if (readOnly) return
    const next = [...fragments, { label: `tab-${fragments.length + 1}.py`, language: 'python', content: '' }]
    setFragments(next)
    setActiveIdx(next.length - 1)
    scheduleSave({ fragments: next })
  }

  const removeFragment = (idx: number) => {
    if (readOnly || fragments.length <= 1) return
    const next = fragments.filter((_, i) => i !== idx)
    setFragments(next)
    setActiveIdx(Math.max(0, Math.min(activeIdx, next.length - 1)))
    scheduleSave({ fragments: next })
  }

  const addTag = (raw: string) => {
    const t = raw.trim().replace(/^#/, '')
    if (!t || tags.some((x) => x.toLowerCase() === t.toLowerCase())) {
      setTagInput('')
      return
    }
    const next = [...tags, t]
    setTags(next)
    setTagInput('')
    scheduleSave({ tags: next })
  }

  const removeTag = (name: string) => {
    if (readOnly) return
    const next = tags.filter((t) => t !== name)
    setTags(next)
    scheduleSave({ tags: next })
  }

  const handleFormatSQL = () => {
    if (!activeFrag || readOnly) return
    try {
      const formatted = formatSQL(activeFrag.content, { language: 'sql' })
      updateActiveFrag({ content: formatted })
      onNotify('SQL formatted')
    } catch (e) {
      onNotify(`Format failed: ${(e as Error).message}`)
    }
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      onNotify('Copied to clipboard')
    } catch {
      onNotify('Clipboard copy failed')
    }
  }

  const handleCopyClick = () => {
    if (!activeFrag) return
    const vars = extractPlaceholders(activeFrag.content)
    if (vars.length > 0) {
      const values: Record<string, string> = {}
      for (const v of vars) values[v] = ''
      setVarModal({ vars, values })
      return
    }
    void copyText(activeFrag.content)
  }

  const confirmVarCopy = (e: Event) => {
    e.preventDefault()
    if (!activeFrag || !varModal) return
    let out = activeFrag.content
    for (const v of varModal.vars) {
      const val = varModal.values[v] ?? ''
      out = out.replace(new RegExp(`\\{\\{\\s*${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'g'), val)
    }
    setVarModal(null)
    void copyText(out)
  }

  return (
    <main class="flex-1 flex flex-col min-w-0 bg-white dark:bg-zinc-950">
      {/* Header Metadata */}
      <div class="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 space-y-2.5">
        <div class="flex items-center gap-2">
          <input
            type="text"
            value={title}
            disabled={readOnly}
            onInput={(e) => {
              const val = (e.target as HTMLInputElement).value
              setTitle(val)
              scheduleSave({
                title: val.trim() || 'Untitled Snippet',
                folderId,
                description,
                isFavorite,
                tags,
                fragments,
              })
            }}
            class="flex-1 bg-transparent text-base font-semibold text-zinc-900 dark:text-zinc-100 outline-none placeholder-zinc-400"
            placeholder="Snippet title..."
          />

          <span class="text-[11px] text-zinc-400">
            {savingState === 'saving' ? 'Saving...' : savingState === 'dirty' ? 'Unsaved' : 'Saved'}
          </span>

          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              const nextFav = !isFavorite
              setIsFavorite(nextFav)
              scheduleSave({ isFavorite: nextFav })
            }}
            title="Toggle favorite"
            class={`rounded px-2 py-1 text-sm ${
              isFavorite ? 'text-amber-400' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {isFavorite ? '★' : '☆'}
          </button>

          {!readOnly && snippet.isDeleted ? (
            <>
              <button
                type="button"
                onClick={() => void onRestore(snippet.id)}
                class="rounded bg-emerald-600/20 px-2.5 py-1 text-xs font-medium text-emerald-400 hover:bg-emerald-600/30"
              >
                Restore
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirm({
                    title: 'Delete Forever',
                    message: `Permanently delete "${snippet.title}"? This cannot be undone.`,
                    confirmLabel: 'Delete Forever',
                    onConfirm: () => onDelete(snippet.id, true),
                  })
                }}
                class="rounded bg-red-600/20 px-2.5 py-1 text-xs font-medium text-red-400 hover:bg-red-600/30"
              >
                Delete Forever
              </button>
            </>
          ) : (
            !readOnly && (
              <button
                type="button"
                onClick={() => void onDelete(snippet.id, false)}
                title="Move to Trash"
                class="rounded px-2 py-1 text-xs text-zinc-400 hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                Trash
              </button>
            )
          )}
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={folderId}
            disabled={readOnly}
            onChange={(e) => {
              const fid = (e.target as HTMLSelectElement).value
              setFolderId(fid)
              scheduleSave({ folderId: fid })
            }}
            class="rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-2 py-1 text-xs text-zinc-700 dark:text-zinc-300 outline-none"
          >
            <option value="">Uncategorized</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <div class="flex flex-wrap items-center gap-1">
            {tags.map((t) => (
              <span
                key={t}
                class="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] text-indigo-400"
              >
                #{t}
                {!readOnly && (
                  <button type="button" onClick={() => removeTag(t)} class="hover:text-white">
                    ×
                  </button>
                )}
              </span>
            ))}
            {!readOnly && (
              <input
                type="text"
                value={tagInput}
                placeholder="+ tag"
                onInput={(e) => setTagInput((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault()
                    addTag(tagInput)
                  }
                }}
                onBlur={() => {
                  if (tagInput.trim()) addTag(tagInput)
                }}
                class="w-20 bg-transparent px-1 py-0.5 text-xs text-zinc-600 dark:text-zinc-300 outline-none placeholder-zinc-500"
              />
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowDesc((v) => !v)}
            class="ml-auto text-[11px] text-zinc-500 hover:text-zinc-300"
          >
            {showDesc ? 'Hide Notes' : 'Notes'}
          </button>
        </div>

        {showDesc && (
          <textarea
            rows={2}
            value={description}
            disabled={readOnly}
            placeholder="Description or usage notes..."
            onInput={(e) => {
              const val = (e.target as HTMLTextAreaElement).value
              setDescription(val)
              scheduleSave({ description: val })
            }}
            class="w-full rounded border border-zinc-300 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 outline-none focus:border-indigo-500"
          />
        )}
      </div>

      {/* Fragment Tabs & Toolbar */}
      <div class="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50">
        <div class="flex items-center gap-1 overflow-x-auto">
          {fragments.map((frag, idx) => {
            const active = idx === activeIdx
            return (
              <div
                key={frag.id || idx}
                onClick={() => setActiveIdx(idx)}
                onDblClick={() => {
                  if (!readOnly) setRenamingIdx(idx)
                }}
                class={`group flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs cursor-pointer shrink-0 ${
                  active
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs font-medium'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                {renamingIdx === idx ? (
                  <input
                    type="text"
                    value={frag.label}
                    autoFocus
                    onInput={(e) => {
                      const val = (e.target as HTMLInputElement).value
                      updateActiveFrag({ label: val })
                    }}
                    onBlur={() => setRenamingIdx(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') setRenamingIdx(null)
                    }}
                    class="w-24 bg-transparent border-b border-indigo-500 outline-none text-xs"
                  />
                ) : (
                  <span>{frag.label}</span>
                )}
                {!readOnly && fragments.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      removeFragment(idx)
                    }}
                    class="opacity-0 group-hover:opacity-70 hover:!opacity-100 text-xs"
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })}
          {!readOnly && (
            <button
              type="button"
              onClick={addFragment}
              title="Add tab"
              class="rounded px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800"
            >
              +
            </button>
          )}
        </div>

        <div class="flex items-center gap-2 shrink-0">
          {activeFrag && (
            <select
              value={activeFrag.language}
              disabled={readOnly}
              onChange={(e) => updateActiveFrag({ language: (e.target as HTMLSelectElement).value })}
              class="rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-xs text-zinc-700 dark:text-zinc-300 outline-none"
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          )}

          {!readOnly && activeFrag?.language === 'sql' && (
            <button
              type="button"
              onClick={handleFormatSQL}
              class="rounded border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800"
            >
              Format SQL
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyClick}
            title="Copy active tab (Cmd/Ctrl+Shift+C)"
            class="rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Copy
          </button>
        </div>
      </div>

      {/* CodeMirror Editor */}
      <div class="flex-1 min-h-0 overflow-hidden">
        {activeFrag && (
          <CodeEditor
            value={activeFrag.content}
            language={activeFrag.language}
            dark={dark}
            fontSize={fontSize}
            readOnly={readOnly}
            onChange={(val) => updateActiveFrag({ content: val })}
          />
        )}
      </div>

      {/* Variable Fill-in Modal */}
      {varModal && (
        <div
          class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setVarModal(null)}
        >
          <form
            onSubmit={confirmVarCopy}
            onClick={(e) => e.stopPropagation()}
            class="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 p-4 shadow-xl space-y-3"
          >
            <h3 class="text-sm font-semibold text-zinc-100">Fill Template Variables</h3>
            <div class="space-y-2 max-h-64 overflow-y-auto">
              {varModal.vars.map((v) => (
                <div key={v} class="space-y-1">
                  <label class="block text-xs font-mono text-zinc-400">{`{{${v}}}`}</label>
                  <input
                    type="text"
                    value={varModal.values[v] ?? ''}
                    onInput={(e) =>
                      setVarModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              values: { ...prev.values, [v]: (e.target as HTMLInputElement).value },
                            }
                          : null,
                      )
                    }
                    class="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-indigo-500"
                  />
                </div>
              ))}
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVarModal(null)}
                class="rounded px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                class="rounded bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Copy Filled Snippet
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  )
}
