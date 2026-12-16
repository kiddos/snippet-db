import { useEffect, useRef, useState } from 'preact/hooks'
import { api } from '../api'
import type { Snippet } from '../types'

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  onSelect: (id: string) => void
  onNotify: (msg: string) => void
}

export function CommandPalette({ open, onClose, onSelect, onNotify }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Snippet[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIdx(0)
    window.setTimeout(() => inputRef.current?.focus(), 10)
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const list = await api.listSnippets({ q: query })
        if (!cancelled) {
          setResults(list.slice(0, 20))
          setActiveIdx(0)
        }
      } catch {
        // ignore transient search errors
      }
    }, 60)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query])

  if (!open) return null

  const copyPrimary = async (sn: Snippet) => {
    const content = sn.fragments[0]?.content ?? ''
    try {
      await navigator.clipboard.writeText(content)
      onNotify(`Copied "${sn.title}"`)
      onClose()
    } catch {
      onNotify('Clipboard copy failed')
    }
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => Math.min(Math.max(0, results.length - 1), i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault()
      const sn = results[activeIdx]
      if (e.metaKey || e.ctrlKey) {
        void copyPrimary(sn)
      } else {
        onSelect(sn.id)
        onClose()
      }
    }
  }

  return (
    <div
      class="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20 p-4"
      onClick={onClose}
    >
      <div
        class="w-full max-w-xl rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div class="border-b border-zinc-800 px-4 py-3 flex items-center gap-2">
          <span class="text-zinc-500 text-sm">⌘</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            placeholder="Search snippets... (e.g. lang:sql tag:prod pg_stat)"
            class="flex-1 bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none"
          />
          <span class="text-[11px] text-zinc-500">ESC</span>
        </div>

        <div class="max-h-80 overflow-y-auto divide-y divide-zinc-800/60">
          {results.length === 0 ? (
            <div class="p-6 text-center text-xs text-zinc-500">No matching snippets</div>
          ) : (
            results.map((sn, idx) => {
              const active = idx === activeIdx
              const preview = sn.fragments[0]?.content.split('\n')[0]?.slice(0, 80) ?? ''
              return (
                <div
                  key={sn.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onSelect(sn.id)
                    onClose()
                  }}
                  class={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer ${
                    active ? 'bg-indigo-600/20' : 'hover:bg-zinc-800/50'
                  }`}
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="text-xs font-medium text-zinc-100 truncate">{sn.title}</span>
                      {sn.fragments[0] && (
                        <span class="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
                          {sn.fragments[0].language}
                        </span>
                      )}
                      {sn.tags.slice(0, 2).map((t) => (
                        <span key={t.id} class="text-[10px] text-indigo-400">
                          #{t.name}
                        </span>
                      ))}
                    </div>
                    {preview && (
                      <div class="mt-0.5 truncate text-[11px] font-mono text-zinc-500">
                        {preview}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      void copyPrimary(sn)
                    }}
                    class="shrink-0 rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-300 hover:bg-zinc-800"
                  >
                    Copy
                  </button>
                </div>
              )
            })
          )}
        </div>

        <div class="border-t border-zinc-800 px-4 py-2 flex items-center justify-between text-[11px] text-zinc-500">
          <span>↑↓ navigate • ↵ open • ⌘↵ copy</span>
          <span>{results.length} shown</span>
        </div>
      </div>
    </div>
  )
}
