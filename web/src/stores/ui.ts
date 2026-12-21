import { create } from 'zustand'

export interface ToastOptions {
  durationMs?: number
  actionLabel?: string
  onAction?: () => void
}

export interface ToastItem {
  id: number
  message: string
  durationMs: number
  actionLabel?: string
  onAction?: () => void
}

interface UiState {
  toasts: ToastItem[]
  shortcutsOpen: boolean
  setShortcutsOpen(open: boolean): void
  pushToast(message: string, options?: ToastOptions): number
  dismissToast(id: number): void
}

let nextToastId = 1

export const useUiStore = create<UiState>((set) => ({
  toasts: [],
  shortcutsOpen: false,
  setShortcutsOpen(shortcutsOpen) {
    set({ shortcutsOpen })
  },
  pushToast(message, options = {}) {
    const id = nextToastId
    nextToastId += 1
    const toast: ToastItem = {
      id,
      message,
      durationMs: options.durationMs ?? 4200,
      ...(options.actionLabel ? { actionLabel: options.actionLabel } : {}),
      ...(options.onAction ? { onAction: options.onAction } : {}),
    }
    set((state) => ({ toasts: [...state.toasts.slice(-2), toast] }))
    return id
  },
  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
  },
}))

export function pushToast(message: string, options: ToastOptions = {}): number {
  return useUiStore.getState().pushToast(message, options)
}
