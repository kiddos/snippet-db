import { useEffect, useRef } from 'preact/hooks'
import { Annotation, Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { defaultHighlightStyle, syntaxHighlighting, bracketMatching } from '@codemirror/language'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { markdown } from '@codemirror/lang-markdown'
import { json } from '@codemirror/lang-json'
import { javascript } from '@codemirror/lang-javascript'
import { oneDark } from '@codemirror/theme-one-dark'

import { DEFAULT_FONT_SIZE } from '../types'

interface CodeEditorProps {
  value: string
  language: string
  dark: boolean
  fontSize?: number
  readOnly?: boolean
  onChange: (value: string) => void
}

const externalSync = Annotation.define<boolean>()

function langExtension(lang: string) {
  switch (lang.toLowerCase()) {
    case 'python':
    case 'py':
      return python()
    case 'sql':
      return sql()
    case 'markdown':
    case 'md':
      return markdown()
    case 'json':
      return json()
    case 'javascript':
    case 'js':
      return javascript()
    case 'typescript':
    case 'ts':
      return javascript({ typescript: true })
    default:
      return []
  }
}

function fontSizeTheme(size: number) {
  return EditorView.theme({
    '&': { fontSize: `${size}px` },
  })
}

export function CodeEditor({
  value,
  language,
  dark,
  fontSize = DEFAULT_FONT_SIZE,
  readOnly = false,
  onChange,
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const langComp = useRef(new Compartment())
  const themeComp = useRef(new Compartment())
  const fontSizeComp = useRef(new Compartment())
  const readOnlyComp = useRef(new Compartment())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const emittedQueueRef = useRef<string[]>([])

  useEffect(() => {
    if (!containerRef.current) return

    const lightTheme = EditorView.theme({
      '&': { backgroundColor: '#ffffff', color: '#18181b' },
      '.cm-gutters': { backgroundColor: '#f4f4f5', color: '#71717a', borderRight: '1px solid #e4e4e7' },
    })

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        bracketMatching(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        langComp.current.of(langExtension(language)),
        themeComp.current.of(dark ? oneDark : lightTheme),
        fontSizeComp.current.of(fontSizeTheme(fontSize)),
        readOnlyComp.current.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.transactions.some((tr) => tr.annotation(externalSync))) {
            const nextVal = update.state.doc.toString()
            emittedQueueRef.current.push(nextVal)
            if (emittedQueueRef.current.length > 100) {
              emittedQueueRef.current.shift()
            }
            onChangeRef.current(nextVal)
          }
        }),
      ],
    })

    const view = new EditorView({ state, parent: containerRef.current })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [])

  // Sync external value changes (e.g., switching tabs/snippets or SQL format)
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const idx = emittedQueueRef.current.indexOf(value)
    if (idx !== -1) {
      emittedQueueRef.current.splice(0, idx + 1)
      return
    }
    const current = view.state.doc.toString()
    if (current !== value) {
      emittedQueueRef.current.length = 0
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        annotations: externalSync.of(true),
      })
    }
  }, [value])

  // Sync language
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: langComp.current.reconfigure(langExtension(language)),
    })
  }, [language])

  // Sync theme
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const lightTheme = EditorView.theme({
      '&': { backgroundColor: '#ffffff', color: '#18181b' },
      '.cm-gutters': { backgroundColor: '#f4f4f5', color: '#71717a', borderRight: '1px solid #e4e4e7' },
    })
    view.dispatch({
      effects: themeComp.current.reconfigure(dark ? oneDark : lightTheme),
    })
  }, [dark])

  // Sync font size
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: fontSizeComp.current.reconfigure(fontSizeTheme(fontSize)),
    })
  }, [fontSize])

  // Sync readOnly
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: readOnlyComp.current.reconfigure(EditorState.readOnly.of(readOnly)),
    })
  }, [readOnly])

  return <div ref={containerRef} class="h-full w-full overflow-hidden" />
}
