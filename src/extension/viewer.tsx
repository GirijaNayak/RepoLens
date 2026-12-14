import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import mermaid from 'mermaid'
import { MermaidViewerOverlay } from '../renderer/components/MermaidDiagram'
import '../renderer/styles/globals.css'
import { DIAGRAM_VIEWER_SESSION_KEY } from './bridge'

window.__REPOLENS_RUNTIME__ = 'extension'
document.documentElement.classList.add('repolens-extension')

function PopoutViewerApp() {
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadAndRender = async () => {
      try {
        const data = await chrome.storage.session.get(DIAGRAM_VIEWER_SESSION_KEY)
        const payload = data[DIAGRAM_VIEWER_SESSION_KEY] as
          | { mermaidCode?: string; title?: string }
          | undefined

        if (!payload?.mermaidCode?.trim()) {
          if (!cancelled) setError('No diagram data found for this window.')
          return
        }

        if (payload.title) {
          document.title = `RepoLens — ${payload.title}`
        }

        mermaid.initialize({
          startOnLoad: false,
          theme: 'base',
          securityLevel: 'strict',
          flowchart: { htmlLabels: false, curve: 'basis' },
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

        const code = payload.mermaidCode.trim()
        await mermaid.parse(code)
        const { svg } = await mermaid.render('repolens-popout-diagram', code)
        if (!cancelled) {
          setSvgMarkup(svg)
        }
      } catch {
        if (!cancelled) {
          setError('Unable to render Mermaid diagram.')
        }
      }
    }

    void loadAndRender()
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <div className="w-full h-screen bg-[#0A0A0A] text-[#EDEDED] flex items-center justify-center p-6 text-xs font-mono">
        {error}
      </div>
    )
  }

  if (!svgMarkup) {
    return (
      <div className="w-full h-screen bg-[#0A0A0A] text-[#71717A] flex items-center justify-center p-6 text-xs font-mono">
        Rendering architecture diagram...
      </div>
    )
  }

  return (
    <div className="relative w-full h-screen bg-[#0A0A0A]">
      <MermaidViewerOverlay svgMarkup={svgMarkup} onClose={() => window.close()} isPopout />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PopoutViewerApp />
  </StrictMode>
)
