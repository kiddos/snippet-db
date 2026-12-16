import { useEffect } from 'preact/hooks'

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  onConfirm: () => void | Promise<void>
}

interface ConfirmModalProps {
  options: ConfirmOptions | null
  onClose: () => void
}

export function ConfirmModal({ options, onClose }: ConfirmModalProps) {
  useEffect(() => {
    if (!options) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [options, onClose])

  if (!options) return null

  const handleConfirm = async () => {
    const fn = options.onConfirm
    onClose()
    await fn()
  }

  return (
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        class="w-full max-w-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5 shadow-2xl space-y-4 text-zinc-900 dark:text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="space-y-1.5">
          <h3 class="text-sm font-semibold">{options.title}</h3>
          <p class="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {options.message}
          </p>
        </div>

        <div class="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            class="rounded-md border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => void handleConfirm()}
            class="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
          >
            {options.confirmLabel ?? 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
