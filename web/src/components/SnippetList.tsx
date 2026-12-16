import type { Snippet } from '../types'

interface SnippetListProps {
  snippets: Snippet[]
  selectedId: string | null
  searchQuery: string
  langFilter: string
  readOnly: boolean
  loading: boolean
  onSearchChange: (q: string) => void
  onLangFilterChange: (lang: string) => void
  onSelectSnippet: (id: string) => void
  onCreateSnippet: () => void
  onOpenPalette: () => void
}

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000))
  if (diffSec < 60) return 'just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  return `${Math.floor(diffSec / 86400)}d ago`
}

export function SnippetList({
  snippets,
  selectedId,
  searchQuery,
  langFilter,
  readOnly,
  loading,
  onSearchChange,
  onLangFilterChange,
  onSelectSnippet,
  onCreateSnippet,
  onOpenPalette,
}: SnippetListProps) {
  const pills = [
    { id: '', label: 'All' },
    { id: 'sql', label: 'SQL' },
    { id: 'python', label: 'Python' },
    { id: 'markdown', label: 'MD' },
  ]

  return (
    <section class="w-72 shrink-0 flex flex-col border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
      <div class="p-2.5 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
        <div class="flex items-center gap-1.5">
          <div class="relative flex-1">
            <input
              type="text"
              value={searchQuery}
              onInput={(e) => onSearchChange((e.target as HTMLInputElement).value)}
              placeholder="Search (lang:sql, tag:...)"
              class="w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 pl-2.5 pr-10 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:border-indigo-500 outline-none"
            />
            <button
              type="button"
              onClick={onOpenPalette}
              title="Command Palette (Cmd/Ctrl+K)"
              class="absolute right-1.5 top-1/2 -translate-y-1/2 rounded border border-zinc-300 dark:border-zinc-700 px-1 py-0.5 text-[10px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              ⌘K
            </button>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={onCreateSnippet}
              title="New Snippet (Cmd/Ctrl+N)"
              class="shrink-0 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              + New
            </button>
          )}
        </div>

        <div class="flex items-center gap-1">
          {pills.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onLangFilterChange(p.id)}
              class={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                langFilter === p.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div class="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900">
        {loading ? (
          <div class="p-4 text-xs text-zinc-500">Searching...</div>
        ) : snippets.length === 0 ? (
          <div class="p-6 text-center text-xs text-zinc-500 space-y-2">
            <p>No snippets found.</p>
            {!readOnly && (
              <button
                type="button"
                onClick={onCreateSnippet}
                class="text-indigo-500 hover:underline"
              >
                Create your first snippet
              </button>
            )}
          </div>
        ) : (
          snippets.map((sn) => {
            const active = sn.id === selectedId
            const langs = Array.from(new Set(sn.fragments.map((f) => f.language)))
            return (
              <button
                key={sn.id}
                type="button"
                onClick={() => onSelectSnippet(sn.id)}
                class={`w-full text-left px-3 py-2.5 transition-colors ${
                  active
                    ? 'bg-indigo-600/10 border-l-2 border-l-indigo-500'
                    : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                }`}
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="font-medium text-xs text-zinc-900 dark:text-zinc-100 truncate">
                    {sn.title}
                  </span>
                  {sn.isFavorite && <span class="text-amber-400 text-xs shrink-0">★</span>}
                </div>
                <div class="mt-1 flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1 flex-wrap">
                    {langs.slice(0, 3).map((l) => (
                      <span
                        key={l}
                        class="rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-600 dark:text-zinc-300"
                      >
                        {l}
                      </span>
                    ))}
                    {sn.tags.slice(0, 2).map((t) => (
                      <span key={t.id} class="text-[10px] text-indigo-500 dark:text-indigo-400">
                        #{t.name}
                      </span>
                    ))}
                  </div>
                  <span class="text-[10px] text-zinc-400 shrink-0">
                    {formatRelative(sn.updatedAt)}
                  </span>
                </div>
              </button>
            )
          })
        )}
      </div>
    </section>
  )
}
