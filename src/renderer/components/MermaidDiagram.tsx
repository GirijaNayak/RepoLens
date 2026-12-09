import { useEffect, useState } from 'react'
import mermaid from 'mermaid'

interface MermaidDiagramProps {
  code: string
}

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

export function MermaidDiagram({ code }: MermaidDiagramProps) {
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

      <div
        className="vercel-dot-grid rounded-lg border border-[#242424] p-2.5 max-h-[220px] overflow-auto custom-scrollbar flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  )
}
