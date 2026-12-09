import { useEffect, useState } from 'react'
import mermaid from 'mermaid'
import { Workflow } from 'lucide-react'

interface MermaidDiagramProps {
  code: string
}

let mermaidInitialized = false
let renderSequence = 0

function ensureMermaidInit() {
  if (mermaidInitialized) return
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'strict',
    flowchart: {
      htmlLabels: false,
      curve: 'basis'
    },
    themeVariables: {
      darkMode: true,
      background: '#0f172a',
      primaryColor: '#312e81',
      primaryTextColor: '#f8fafc',
      primaryBorderColor: '#6366f1',
      lineColor: '#38bdf8',
      secondaryColor: '#1e293b',
      tertiaryColor: '#1e293b',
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
    const renderId = `repoplain-mermaid-${++renderSequence}`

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
        // Clean up any error SVG element Mermaid may have attached to body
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
    <section className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-300">
        <Workflow className="w-3.5 h-3.5" />
        <span>Big-Picture Flow</span>
      </div>

      <div
        className="rounded-xl bg-slate-900/70 border border-slate-700/60 p-3 overflow-x-auto custom-scrollbar flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
        // Safe: mermaid runs with securityLevel: 'strict' and htmlLabels: false
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  )
}
