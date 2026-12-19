import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const ROW_UNIT = 4

/**
 * Unmount-free dynamic multi-column masonry layout built on CSS Grid auto-rows +
 * ResizeObserver. Every child stays in a single flat grid container (preserving
 * React state, focus, and WebGL map contexts across resizes and expand/collapse
 * transitions), while CSS Grid automatically packs each card into the shortest
 * available column with zero horizontal row lock-in or empty voids.
 */
export function MasonryGrid({
  children,
  className = 'lg:grid-cols-2',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={`relative grid grid-cols-1 gap-x-6 gap-y-0 items-start -mb-6 ${className}`}
      style={{ gridAutoRows: `${ROW_UNIT}px` }}
    >
      {children}
    </div>
  )
}

/**
 * Wraps a single card inside `MasonryGrid`. Automatically measures live content
 * height via ResizeObserver (including dynamic expands/collapses) and collapses
 * completely out of grid flow when its child renders empty/null.
 */
export function MasonryItem({
  children,
  id,
  gapPx = 24,
  className = '',
}: {
  children: ReactNode
  id?: string
  gapPx?: number
  className?: string
}) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [height, setHeight] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return

    const measure = () => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      setHeight((prev) => (prev === next ? prev : next))
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const isEmpty = height === 0
  const span = height != null && height > 0 ? Math.ceil((height + gapPx) / ROW_UNIT) : undefined

  return (
    <div
      id={id}
      className={
        isEmpty
          ? 'absolute top-0 left-0 w-full h-0 overflow-hidden opacity-0 pointer-events-none'
          : `min-w-0 scroll-mt-4 ${className}`
      }
      style={isEmpty ? undefined : { gridRowEnd: span ? `span ${span}` : undefined, paddingBottom: `${gapPx}px` }}
    >
      <div ref={contentRef} className="min-w-0">
        {children}
      </div>
    </div>
  )
}
