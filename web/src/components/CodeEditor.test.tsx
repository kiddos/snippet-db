import { render } from 'preact'
import { useState } from 'preact/hooks'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snippet } from '../types'
import { CodeEditor } from './CodeEditor'
import { EditorPane } from './EditorPane'

function flushEffects(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 60)
  })
}

function getEditorView(container: HTMLElement): EditorView {
  const cm = container.querySelector('.cm-editor')
  if (!cm) throw new Error('CodeMirror .cm-editor element not found')
  const view = EditorView.findFromDOM(cm as HTMLElement)
  if (!view) throw new Error('EditorView instance not found on .cm-editor')
  return view
}

function makeSnippet(overrides: Partial<Snippet> = {}): Snippet {
  const now = '2026-12-17T00:00:00Z'
  return {
    id: 'snip-1',
    folderId: '',
    title: 'Test SQL',
    description: '',
    isFavorite: false,
    isDeleted: false,
    tags: [],
    fragments: [
      {
        id: 'frag-1',
        snippetId: 'snip-1',
        label: 'query.sql',
        language: 'sql',
        content: '',
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('CodeEditor & EditorPane integration', () => {
  let host: HTMLDivElement

  afterEach(() => {
    if (host) {
      render(null, host)
      host.remove()
    }
    vi.useRealTimers()
  })

  it('does not loop or clobber text when rapid typing outpaces value prop updates', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)

    const onChangeSpy = vi.fn()
    function Wrapper() {
      const [val, setVal] = useState('')
      return (
        <CodeEditor
          value={val}
          language="sql"
          dark={true}
          onChange={(next) => {
            onChangeSpy(next)
            setVal(next)
          }}
        />
      )
    }

    render(<Wrapper />, host)
    await flushEffects()

    const view = getEditorView(host)
    const lines = [
      'SELECT u.id, u.name, u.email\n',
      'FROM users u\n',
      'JOIN orders o ON o.user_id = u.id\n',
      "WHERE o.created_at >= NOW() - INTERVAL '30 days'\n",
      'ORDER BY o.total DESC;',
    ]

    // Dispatch rapid character-by-character edits before effects flush
    let pos = 0
    let totalChars = 0
    for (const line of lines) {
      for (const ch of line) {
        view.dispatch({
          changes: { from: pos, to: pos, insert: ch },
          selection: { anchor: pos + 1 },
        })
        pos += 1
        totalChars += 1
      }
    }

    await flushEffects()

    expect(view.state.doc.toString()).toBe(lines.join(''))
    expect(view.state.selection.main.head).toBe(pos)
    expect(onChangeSpy).toHaveBeenCalledTimes(totalChars)
  })

  it('ignores stale locally-emitted value props without reverting newer editor text', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)

    const onChangeSpy = vi.fn()
    render(<CodeEditor value="SELECT 1" language="sql" dark={false} onChange={onChangeSpy} />, host)
    await flushEffects()

    const view = getEditorView(host)
    // User types "2" then "3"
    view.dispatch({ changes: { from: 8, to: 8, insert: '2' }, selection: { anchor: 9 } })
    view.dispatch({ changes: { from: 9, to: 9, insert: '3' }, selection: { anchor: 10 } })

    expect(onChangeSpy).toHaveBeenCalledTimes(2)

    // Parent renders with the lagging/stale value "SELECT 12"
    render(<CodeEditor value="SELECT 12" language="sql" dark={false} onChange={onChangeSpy} />, host)
    await flushEffects()

    expect(view.state.doc.toString()).toBe('SELECT 123')
    expect(view.state.selection.main.head).toBe(10)
    expect(onChangeSpy).toHaveBeenCalledTimes(2)
  })

  it('syncs external updates (Format SQL and snippet switching) without echo loops', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)

    const onSave = vi.fn().mockResolvedValue(undefined)
    const noop = vi.fn()

    const s1 = makeSnippet({
      id: 'snip-1',
      fragments: [
        {
          id: 'frag-1',
          snippetId: 'snip-1',
          label: 'query.sql',
          language: 'sql',
          content: 'select id,name from users',
          sortOrder: 0,
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
      ],
    })
    const s2 = makeSnippet({
      id: 'snip-2',
      title: 'Second Snippet',
      fragments: [
        {
          id: 'frag-2',
          snippetId: 'snip-2',
          label: 'other.sql',
          language: 'sql',
          content: 'SELECT 42;',
          sortOrder: 0,
          createdAt: '2026-12-17T00:00:00Z',
          updatedAt: '2026-12-17T00:00:00Z',
        },
      ],
    })

    render(
      <EditorPane
        snippet={s1}
        folders={[]}
        dark={true}
        readOnly={false}
        onSave={onSave}
        onDelete={noop}
        onRestore={noop}
        onNotify={noop}
        onConfirm={noop}
      />,
      host,
    )
    await flushEffects()

    const view = getEditorView(host)
    expect(view.state.doc.toString()).toBe('select id,name from users')

    const formatBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Format SQL'),
    )
    expect(formatBtn).toBeTruthy()
    formatBtn!.click()
    await flushEffects()

    const formatted = view.state.doc.toString()
    expect(formatted).toBe('select\n  id,\n  name\nfrom\n  users')

    // Wait past the 400ms auto-save debounce
    await new Promise((r) => setTimeout(r, 450))
    expect(onSave).toHaveBeenCalledTimes(1)

    // Switch to another snippet; external sync must update editor without calling onSave again
    render(
      <EditorPane
        snippet={s2}
        folders={[]}
        dark={true}
        readOnly={false}
        onSave={onSave}
        onDelete={noop}
        onRestore={noop}
        onNotify={noop}
        onConfirm={noop}
      />,
      host,
    )
    await flushEffects()

    expect(view.state.doc.toString()).toBe('SELECT 42;')
    await new Promise((r) => setTimeout(r, 450))
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('continues typing cleanly across auto-save in EditorPane without freezing', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)

    const onSave = vi.fn().mockResolvedValue(undefined)
    const noop = vi.fn()
    const snippet = makeSnippet()

    render(
      <EditorPane
        snippet={snippet}
        folders={[]}
        dark={true}
        readOnly={false}
        onSave={onSave}
        onDelete={noop}
        onRestore={noop}
        onNotify={noop}
        onConfirm={noop}
      />,
      host,
    )
    await flushEffects()

    const view = getEditorView(host)
    const part1 = 'SELECT u.id\nFROM users u\n'
    view.dispatch({
      changes: { from: 0, to: 0, insert: part1 },
      selection: { anchor: part1.length },
    })

    // Wait for 400ms auto-save to fire
    await new Promise((r) => setTimeout(r, 450))
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][1].fragments?.[0].content).toBe(part1)

    // Type more after auto-save
    const part2 = 'WHERE u.active = true;'
    view.dispatch({
      changes: { from: part1.length, to: part1.length, insert: part2 },
      selection: { anchor: part1.length + part2.length },
    })

    await new Promise((r) => setTimeout(r, 450))
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(view.state.doc.toString()).toBe(part1 + part2)
    expect(onSave.mock.calls[1][1].fragments?.[0].content).toBe(part1 + part2)
  })
})
