import type { ReactNode } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface PopoverProps {
  anchor: HTMLElement
  onClose: () => void
  label: string
  children: ReactNode
  className?: string
  width?: number
  align?: 'left' | 'right'
}

export function Popover({
  anchor,
  onClose,
  label,
  children,
  className = '',
  width,
  align = 'left',
}: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect()
    const popoverWidth = width ?? ref.current?.offsetWidth ?? 260
    const popoverHeight = ref.current?.offsetHeight ?? 240
    const unclampedLeft = align === 'right' ? rect.right - popoverWidth : rect.left
    const left = Math.min(
      Math.max(8, unclampedLeft),
      Math.max(8, window.innerWidth - popoverWidth - 8),
    )
    const below = rect.bottom + 6
    const top =
      below + popoverHeight <= window.innerHeight - 8
        ? below
        : Math.max(8, rect.top - popoverHeight - 6)
    setPosition({ left, top })
  }, [anchor, align, width])

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('button:not(:disabled)')
    first?.focus({ preventScroll: true })
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && (ref.current?.contains(target) || anchor.contains(target))) return
      onCloseRef.current()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
      // By passive cleanup time unmounting has often moved focus to <body>; return it to a live anchor.
      if (anchor.isConnected) anchor.focus({ preventScroll: true })
    }
  }, [anchor])

  return (
    <div
      className={`popover ${className}`}
      ref={ref}
      role="dialog"
      aria-label={label}
      style={{
        width,
        left: position?.left ?? -9999,
        top: position?.top ?? -9999,
      }}
    >
      {children}
    </div>
  )
}
