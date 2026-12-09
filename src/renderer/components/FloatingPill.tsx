import { useRef, useState, type PointerEvent } from 'react'

interface FloatingPillProps {
  hasActiveRepo: boolean
  onExpand: () => void
}

const DRAG_THRESHOLD_PX = 5

export function FloatingPill({ hasActiveRepo, onExpand }: FloatingPillProps) {
  const [isDragging, setIsDragging] = useState(false)
  const dragStateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    movedPastThreshold: boolean
  } | null>(null)

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.screenX,
      startY: e.screenY,
      lastX: e.screenX,
      lastY: e.screenY,
      movedPastThreshold: false
    }
  }

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current
    if (!state || state.pointerId !== e.pointerId) return

    const totalDistance = Math.hypot(e.screenX - state.startX, e.screenY - state.startY)
    if (!state.movedPastThreshold && totalDistance > DRAG_THRESHOLD_PX) {
      state.movedPastThreshold = true
      setIsDragging(true)
    }

    if (state.movedPastThreshold) {
      const dx = e.screenX - state.lastX
      const dy = e.screenY - state.lastY
      state.lastX = e.screenX
      state.lastY = e.screenY
      if (dx !== 0 || dy !== 0) {
        void window.repoLens.movePill(dx, dy)
      }
    }
  }

  const handlePointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current
    if (!state || state.pointerId !== e.pointerId) return

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    const totalDistance = Math.hypot(e.screenX - state.startX, e.screenY - state.startY)
    const wasDrag = state.movedPastThreshold || totalDistance > DRAG_THRESHOLD_PX

    dragStateRef.current = null
    setIsDragging(false)

    if (wasDrag) {
      void window.repoLens.savePillPosition()
    } else {
      onExpand()
    }
  }

  const handlePointerCancel = (e: PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current
    if (!state || state.pointerId !== e.pointerId) return
    dragStateRef.current = null
    setIsDragging(false)
  }

  return (
    <div className="w-full h-full flex items-center justify-center">
      <button
        type="button"
        aria-label="Open RepoLens (Ctrl+Shift+G)"
        title="RepoLens — Click to summarize this repo, drag to move"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        className={`relative w-[42px] h-[42px] rounded-full flex items-center justify-center
          bg-[#000000] text-[#FFFFFF]
          border border-white/22 hover:border-white/55
          shadow-[0_4px_14px_rgba(0,0,0,0.75)]
          transition-all duration-150 focus:outline-none
          ${isDragging ? 'scale-95 cursor-grabbing' : 'hover:scale-[1.04] active:scale-[0.98] cursor-pointer'}`}
      >
        {/* Geometric monochrome RepoLens mark */}
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-white"
        >
          <path
            d="M12 4L20 18.5H4L12 4Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="14" r="2.1" fill="currentColor" />
        </svg>

        {hasActiveRepo && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 right-0 w-[6px] h-[6px] rounded-full bg-[#22C55E] ring-2 ring-[#000000]"
          />
        )}
      </button>
    </div>
  )
}
