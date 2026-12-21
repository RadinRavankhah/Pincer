import { useEffect, useState } from 'react'
import { type ToastItem, useUiStore } from '../stores/ui'

function ToastView({ toast }: { toast: ToastItem }) {
  const dismiss = useUiStore((s) => s.dismissToast)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const hideTimer = window.setTimeout(() => setLeaving(true), toast.durationMs)
    const removeTimer = window.setTimeout(() => dismiss(toast.id), toast.durationMs + 200)
    return () => {
      window.clearTimeout(hideTimer)
      window.clearTimeout(removeTimer)
    }
  }, [toast.id, toast.durationMs, dismiss])

  return (
    <div className={`toast${leaving ? ' out' : ''}`}>
      <span>{toast.message}</span>
      {toast.actionLabel ? (
        <button
          type="button"
          onClick={() => {
            toast.onAction?.()
            dismiss(toast.id)
          }}
        >
          {toast.actionLabel}
        </button>
      ) : null}
    </div>
  )
}

export function Toasts() {
  const toasts = useUiStore((s) => s.toasts)
  return (
    <div id="toastRoot" aria-live="polite">
      {toasts.map((toast) => (
        <ToastView key={toast.id} toast={toast} />
      ))}
    </div>
  )
}
