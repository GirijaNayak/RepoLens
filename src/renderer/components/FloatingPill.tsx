import { useRef, useState, type PointerEvent } from 'react'
import { BookOpen } from 'lucide-react'

interface FloatingPillProps {
  onExpand: () => void
}

const DRAG_THRESHOLD_PX = 5

export function FloatingPill({ onExpand }: FloatingPillProps) {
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
        void window.repoPlain.movePill(dx, dy)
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
      void window.repoPlain.savePillPosition()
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
    <div className="w-full h-full flex items-center justify-center p-1">
      <button
        type="button"
        aria-label="Open RepoPlain Float (Ctrl+Shift+G)"
        title="RepoPlain Float — Click to explain a repo, drag to move"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        className={`group relative w-13 h-13 rounded-full flex items-center justify-center
          bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-500
          text-white border border-white/25
          shadow-[0_6px_20px_rgba(79,70,229,0.55)]
          transition-transform duration-150 focus:outline-none
          ${isDragging ? 'scale-95 cursor-grabbing' : 'hover:scale-105 active:scale-95 cursor-pointer'}`}
      >
        <span className="absolute inset-0 rounded-full bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
        <BookOpen className="w-6 h-6 relative z-10 drop-shadow-sm" strokeWidth={2.2} />
      </button>
    </div>
  )
}
