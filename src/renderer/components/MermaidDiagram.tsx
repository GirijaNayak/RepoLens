import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import mermaid from 'mermaid'
import { ExternalLink, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { isExtensionRuntime } from '../lib/runtime'

interface MermaidDiagramProps {
  code: string
  onOpenViewer?: (svgMarkup: string) => void
}

interface MermaidViewerOverlayProps {
  svgMarkup: string
  onClose: () => void
  onPopout?: () => void
  isPopout?: boolean
}

const MIN_ZOOM = 75
const MAX_ZOOM = 200
const ZOOM_STEP = 25

let mermaidInitialized = false
let renderSequence = 0

function ensureMermaidInit() {
  if (mermaidInitialized) return
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    flowchart: {
      htmlLabels: false,
      curve: 'basis'
    },
    themeVariables: {
      darkMode: true,
      background: '#0A0A0A',
      primaryColor: '#111111',
      primaryTextColor: '#EDEDED',
      primaryBorderColor: '#3F3F46',
      lineColor: '#71717A',
      secondaryColor: '#161616',
      tertiaryColor: '#000000',
      fontFamily: 'Geist, Inter, sans-serif',
      fontSize: '12px'
    }
  })
  mermaidInitialized = true
}

function buildSizedViewerSvg(rawSvgMarkup: string, zoomPercent: number): string {
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(rawSvgMarkup, 'image/svg+xml')
    const svgEl = doc.querySelector('svg')
    if (!svgEl) return rawSvgMarkup

    let vbWidth = 0
    let vbHeight = 0
    const viewBox = svgEl.getAttribute('viewBox')
    if (viewBox) {
      const parts = viewBox
        .trim()
        .split(/[\s,]+/)
        .map(Number)
      if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
        vbWidth = parts[2]
        vbHeight = parts[3]
      }
    }

    if (vbWidth <= 0 || vbHeight <= 0) {
      const attrW = parseFloat(svgEl.getAttribute('width') ?? '')
      const attrH = parseFloat(svgEl.getAttribute('height') ?? '')
      vbWidth = Number.isFinite(attrW) && attrW > 0 ? attrW : 420
      vbHeight = Number.isFinite(attrH) && attrH > 0 ? attrH : 320
    }

    const baseWidth = Math.min(480, Math.max(340, vbWidth))
    const baseHeight = baseWidth * (vbHeight / vbWidth)
    const displayWidth = Math.round(baseWidth * (zoomPercent / 100))
    const displayHeight = Math.round(baseHeight * (zoomPercent / 100))

    svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    svgEl.setAttribute('width', String(displayWidth))
    svgEl.setAttribute('height', String(displayHeight))
    svgEl.style.maxWidth = 'none'
    svgEl.style.width = `${displayWidth}px`
    svgEl.style.height = `${displayHeight}px`
    svgEl.style.display = 'block'

    return new XMLSerializer().serializeToString(svgEl)
  } catch {
    return rawSvgMarkup
  }
}

export function MermaidDiagram({ code, onOpenViewer }: MermaidDiagramProps) {
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const trimmed = code.trim()
    if (!trimmed) {
      setSvgMarkup(null)
      setFailed(true)
      return
    }

    let cancelled = false
    const renderId = `repolens-mermaid-${++renderSequence}`

    const renderDiagram = async () => {
      try {
        ensureMermaidInit()
        await mermaid.parse(trimmed)
        const { svg } = await mermaid.render(renderId, trimmed)
        if (!cancelled) {
          setSvgMarkup(svg)
          setFailed(false)
        }
      } catch {
        const stray = document.getElementById(renderId) ?? document.getElementById(`d${renderId}`)
        stray?.remove()
        if (!cancelled) {
          setSvgMarkup(null)
          setFailed(true)
        }
      }
    }

    void renderDiagram()

    return () => {
      cancelled = true
      const stray = document.getElementById(renderId) ?? document.getElementById(`d${renderId}`)
      stray?.remove()
    }
  }, [code])

  if (failed || !svgMarkup) {
    return null
  }

  return (
    <section className="space-y-1.5">
      <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
        ARCHITECTURE FLOW
      </div>

      <div className="relative group">
        <span className="pointer-events-none absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#000000] border border-[#333333] text-[10px] font-mono text-[#EDEDED] opacity-70 group-hover:opacity-100 transition-opacity">
          <Maximize2 className="w-2.5 h-2.5" />
          <span>Expand</span>
        </span>

        <button
          type="button"
          onClick={() => onOpenViewer?.(svgMarkup)}
          title="Click to expand diagram"
          aria-label="Expand architecture flow diagram"
          className="geist-focus w-full vercel-dot-grid rounded-lg border border-[#242424] group-hover:border-[#3F3F46] p-2.5 max-h-[220px] overflow-auto custom-scrollbar flex justify-center transition-colors cursor-pointer [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      </div>
    </section>
  )
}

export function MermaidViewerOverlay({
  svgMarkup,
  onClose,
  onPopout,
  isPopout = false
}: MermaidViewerOverlayProps) {
  const isExtension = isExtensionRuntime()
  const [zoom, setZoom] = useState(100)
  const [isPanning, setIsPanning] = useState(false)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const panStateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    scrollLeft: number
    scrollTop: number
  } | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const sizedSvgMarkup = useMemo(
    () => buildSizedViewerSvg(svgMarkup, zoom),
    [svgMarkup, zoom]
  )

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !viewportRef.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    panStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop: viewportRef.current.scrollTop
    }
    setIsPanning(true)
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current
    const vp = viewportRef.current
    if (!pan || !vp || pan.pointerId !== e.pointerId) return
    vp.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX)
    vp.scrollTop = pan.scrollTop - (e.clientY - pan.startY)
  }

  const handlePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current
    if (!pan || pan.pointerId !== e.pointerId) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    panStateRef.current = null
    setIsPanning(false)
  }

  const containerClass =
    isPopout || isExtension
      ? 'fixed inset-0 z-50 bg-[#0A0A0A] flex flex-col overflow-hidden'
      : 'absolute inset-1.5 z-40 rounded-xl bg-[#0A0A0A] border border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden'

  return (
    <div
      role="dialog"
      aria-label="Expanded architecture flow diagram"
      className={containerClass}
    >
      {/* Top Toolbar (40px, pure black, draggable in Electron) */}
      <header
        className={`${isExtension || isPopout ? '' : 'app-drag '}h-[40px] px-3 bg-[#000000] border-b border-[#242424] flex items-center justify-between gap-2 shrink-0`}
      >
        <span className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA] truncate">
          ARCHITECTURE FLOW
        </span>

        <div className={`${isExtension || isPopout ? '' : 'app-no-drag '}flex items-center gap-1.5`}>
          {onPopout && !isPopout && (
            <button
              type="button"
              onClick={onPopout}
              title="Pop out into standalone window"
              className="geist-focus inline-flex items-center gap-1 px-2 h-6 rounded-[6px] bg-[#0A0A0A] hover:bg-[#161616] border border-[#242424] hover:border-[#3F3F46] font-mono text-[10px] text-[#A1A1AA] hover:text-[#EDEDED] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-2.5 h-2.5" />
              <span>Pop out</span>
            </button>
          )}
          <div className="inline-flex items-center rounded-[6px] border border-[#242424] bg-[#0A0A0A] divide-x divide-[#242424]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
              disabled={zoom <= MIN_ZOOM}
              title="Zoom out"
              aria-label="Zoom out"
              className="geist-focus w-6 h-6 flex items-center justify-center text-[#A1A1AA] hover:text-[#EDEDED] hover:bg-[#161616] disabled:opacity-35 transition-colors cursor-pointer rounded-l-[5px]"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="px-2 font-mono text-[11px] text-[#EDEDED] min-w-[44px] text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
              disabled={zoom >= MAX_ZOOM}
              title="Zoom in"
              aria-label="Zoom in"
              className="geist-focus w-6 h-6 flex items-center justify-center text-[#A1A1AA] hover:text-[#EDEDED] hover:bg-[#161616] disabled:opacity-35 transition-colors cursor-pointer rounded-r-[5px]"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoom(100)}
            disabled={zoom === 100}
            title="Reset zoom to 100%"
            className="geist-focus inline-flex items-center gap-1 px-2 h-6 rounded-[6px] bg-[#0A0A0A] hover:bg-[#161616] border border-[#242424] hover:border-[#3F3F46] disabled:opacity-40 font-mono text-[10px] text-[#A1A1AA] hover:text-[#EDEDED] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close diagram viewer (Esc)"
            aria-label="Close diagram viewer"
            className="geist-focus w-[26px] h-[26px] rounded-[6px] flex items-center justify-center text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Scrollable + Drag-to-Pan SVG Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className={`flex-1 overflow-auto custom-scrollbar vercel-dot-grid select-none ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="min-w-full min-h-full grid place-items-center p-5">
          <div
            className="shrink-0"
            dangerouslySetInnerHTML={{ __html: sizedSvgMarkup }}
          />
        </div>
      </div>
    </div>
  )
}
