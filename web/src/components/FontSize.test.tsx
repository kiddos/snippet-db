import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clampFontSize, DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from '../types'
import { CodeEditor } from './CodeEditor'
import { Sidebar } from './Sidebar'

function flushEffects(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 60)
  })
}

describe('configurable editor font size', () => {
  let host: HTMLDivElement

  afterEach(() => {
    if (host) {
      render(null, host)
      host.remove()
    }
  })

  it('clamps and snaps font sizes to valid 0.5px increments', () => {
    expect(clampFontSize(Number.NaN)).toBe(DEFAULT_FONT_SIZE)
    expect(clampFontSize(4)).toBe(MIN_FONT_SIZE)
    expect(clampFontSize(40)).toBe(MAX_FONT_SIZE)
    expect(clampFontSize(15.24)).toBe(15)
    expect(clampFontSize(15.26)).toBe(15.5)
  })

  it('applies and dynamically updates CodeEditor fontSize', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)

    const onChange = vi.fn()
    render(<CodeEditor value="SELECT 1" language="sql" dark={true} fontSize={16} onChange={onChange} />, host)
    await flushEffects()

    const cm = host.querySelector('.cm-editor') as HTMLElement
    expect(cm).toBeTruthy()
    expect(getComputedStyle(cm).fontSize).toBe('16px')

    render(<CodeEditor value="SELECT 1" language="sql" dark={true} fontSize={18.5} onChange={onChange} />, host)
    await flushEffects()

    expect(getComputedStyle(cm).fontSize).toBe('18.5px')
  })

  it('renders Sidebar font size controls and emits step/reset changes', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)

    const onFontSizeChange = vi.fn()
    const noopAsync = vi.fn().mockResolvedValue(undefined)
    const noop = vi.fn()

    render(
      <Sidebar
        folders={[]}
        tags={[]}
        view={{ kind: 'all' }}
        dark={true}
        fontSize={14}
        readOnly={false}
        onSelectView={noop}
        onCreateFolder={noopAsync}
        onRenameFolder={noopAsync}
        onDeleteFolder={noopAsync}
        onDeleteTag={noopAsync}
        onToggleTheme={noop}
        onFontSizeChange={onFontSizeChange}
        onOpenImportExport={noop}
        onConfirm={noop}
      />,
      host,
    )
    await flushEffects()

    const decBtn = host.querySelector('button[aria-label="Decrease font size"]') as HTMLButtonElement
    const incBtn = host.querySelector('button[aria-label="Increase font size"]') as HTMLButtonElement
    const resetBtn = host.querySelector('button[title="Reset font size to default"]') as HTMLButtonElement

    expect(decBtn).toBeTruthy()
    expect(incBtn).toBeTruthy()
    expect(resetBtn.textContent).toBe('14px')

    decBtn.click()
    expect(onFontSizeChange).toHaveBeenCalledWith(13.5)

    incBtn.click()
    expect(onFontSizeChange).toHaveBeenCalledWith(14.5)

    resetBtn.click()
    expect(onFontSizeChange).toHaveBeenCalledWith(DEFAULT_FONT_SIZE)
  })
})
