import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Copy, Download, Terminal } from 'lucide-react'
import {
  buildExportFilename,
  estimateTokenCount,
  formatAgentContextMarkdown,
  formatLlmsTxt,
  type AgentExportInput
} from '../../shared/agentExport'
import { copyTextToClipboard, downloadTextFile } from '../lib/exportActions'

interface AgentExportMenuProps {
  input: AgentExportInput
}

type CopyFeedbackState = 'idle' | 'copied' | 'failed'

export function AgentExportMenu({ input }: AgentExportMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [feedback, setFeedback] = useState<CopyFeedbackState>('idle')
  const containerRef = useRef<HTMLDivElement | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const mdText = useMemo(() => formatAgentContextMarkdown(input), [input])
  const llmsText = useMemo(() => formatLlmsTxt(input), [input])
  const mdTokens = useMemo(() => estimateTokenCount(mdText), [mdText])
  const llmsTokens = useMemo(() => estimateTokenCount(llmsText), [llmsText])

  const triggerFeedback = (nextState: CopyFeedbackState) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current)
    }
    setFeedback(nextState)
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback('idle')
      feedbackTimerRef.current = null
    }, 2000)
  }

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return

    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenuOpen(false)
      }
    }

    document.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  const handleCopy = async (text: string, closeMenuAfter = false) => {
    const ok = await copyTextToClipboard(text)
    triggerFeedback(ok ? 'copied' : 'failed')
    if (closeMenuAfter) {
      setMenuOpen(false)
    }
  }

  const handleDownload = (format: 'agents_md' | 'llms_txt', content: string) => {
    downloadTextFile(buildExportFilename(input, format), content)
    setMenuOpen(false)
  }

  return (
    <div ref={containerRef} className="relative inline-flex shrink-0">
      <div className="inline-flex items-center h-[22px] rounded-md border border-[#262626] bg-[#111111] text-[10px] font-mono text-[#EDEDED]">
        <button
          type="button"
          onClick={() => void handleCopy(mdText, false)}
          title="Copy Agent Context (AGENTS.md) for Cursor, Claude Code, Gemini CLI..."
          aria-label="Copy Agent Context"
          className="geist-focus inline-flex items-center gap-1 h-full px-1.5 rounded-l-[5px] hover:bg-[#1C1C1C] transition-colors cursor-pointer"
        >
          {feedback === 'copied' ? (
            <>
              <Check className="w-3 h-3 text-[#22C55E] shrink-0" />
              <span className="text-[#22C55E]">Copied</span>
            </>
          ) : feedback === 'failed' ? (
            <span className="text-[#FF4545]">Failed</span>
          ) : (
            <>
              <Terminal className="w-3 h-3 text-[#A1A1AA] shrink-0" />
              <span>Agent</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="More agent export options"
          aria-expanded={menuOpen}
          className="geist-focus w-5 h-full flex items-center justify-center border-l border-[#262626] rounded-r-[5px] text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#1C1C1C] transition-colors cursor-pointer"
        >
          <ChevronDown className="w-2.5 h-2.5" />
        </button>
      </div>

      {menuOpen && (
        <div
          role="menu"
          aria-label="Export Agent Context"
          className="absolute right-0 top-full mt-1.5 w-56 bg-[#0A0A0A] border border-[#262626] rounded-lg shadow-xl p-1.5 z-40"
        >
          <div className="px-2 py-1 text-[10px] font-mono text-[#71717A] flex items-center justify-between border-b border-[#1E1E1E] mb-1">
            <span>AGENT EXPORT</span>
            <span>~{mdTokens} tok</span>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => void handleCopy(mdText, true)}
            className="geist-focus w-full flex items-start gap-2 px-2 py-1.5 rounded hover:bg-[#161616] text-left transition-colors cursor-pointer"
          >
            <Copy className="w-3 h-3 text-[#A1A1AA] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#EDEDED]">Copy AGENTS.md</div>
              <div className="font-mono text-[10px] text-[#71717A]">
                Full structured brief (~{mdTokens} tok)
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => void handleCopy(llmsText, true)}
            className="geist-focus w-full flex items-start gap-2 px-2 py-1.5 rounded hover:bg-[#161616] text-left transition-colors cursor-pointer"
          >
            <Copy className="w-3 h-3 text-[#A1A1AA] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#EDEDED]">Copy llms.txt</div>
              <div className="font-mono text-[10px] text-[#71717A]">
                Ultra-compact format (~{llmsTokens} tok)
              </div>
            </div>
          </button>

          <div className="border-t border-[#1E1E1E] my-1" />

          <button
            type="button"
            role="menuitem"
            onClick={() => handleDownload('agents_md', mdText)}
            className="geist-focus w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#161616] text-left transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#A1A1AA] shrink-0" />
            <span className="text-[11px] text-[#EDEDED]">Download AGENTS.md</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => handleDownload('llms_txt', llmsText)}
            className="geist-focus w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#161616] text-left transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#A1A1AA] shrink-0" />
            <span className="text-[11px] text-[#EDEDED]">Download llms.txt</span>
          </button>
        </div>
      )}
    </div>
  )
}
