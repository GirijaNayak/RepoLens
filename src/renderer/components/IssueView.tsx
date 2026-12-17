import { CheckCircle2, ExternalLink, MessageSquare, RefreshCw, Wrench } from 'lucide-react'
import type { AnalyzeIssueSuccess, IssueAnalysisResult } from '../../shared/types'
import { AgentExportMenu } from './AgentExportMenu'
import { JargonGlossary } from './JargonGlossary'

interface IssueViewProps {
  analysis: AnalyzeIssueSuccess
  onReanalyze: () => void
  onOpenExternal: (url: string) => void
}

const STATUS_LABELS: Record<
  IssueAnalysisResult['resolution_status'],
  { label: string; className: string }
> = {
  resolved: {
    label: 'Resolved',
    className: 'bg-[#071A0E] border-[#22C55E]/40 text-[#22C55E]'
  },
  workaround_found: {
    label: 'Workaround Found',
    className: 'bg-[#1A1205] border-[#F5A623]/40 text-[#F5A623]'
  },
  open_unresolved: {
    label: 'Open',
    className: 'bg-[#111111] border-[#3F3F46] text-[#EDEDED]'
  },
  needs_info: {
    label: 'Needs Info',
    className: 'bg-[#1A1205] border-[#F5A623]/40 text-[#F5A623]'
  },
  stalled: {
    label: 'Stalled',
    className: 'bg-[#111111] border-[#242424] text-[#8F8F8F]'
  }
}

export function IssueView({
  analysis,
  onReanalyze,
  onOpenExternal
}: IssueViewProps) {
  const { result } = analysis
  const statusInfo = STATUS_LABELS[result.resolution_status]

  return (
    <div className="space-y-3 pb-1">
      {/* Header & Issue Title */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onOpenExternal(analysis.pageUrl)}
            className="geist-focus min-w-0 inline-flex items-center gap-1 font-mono text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors truncate cursor-pointer rounded"
          >
            <span className="truncate">
              {analysis.owner}/{analysis.repo} #{analysis.issueNumber}
            </span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <span
              className={`px-1.5 py-0.5 rounded border font-mono text-[9px] uppercase tracking-wider ${statusInfo.className}`}
            >
              {statusInfo.label}
            </span>
            {analysis.cached && (
              <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#71717A]">
                CACHED
              </span>
            )}
            <AgentExportMenu
              input={{
                kind: 'issue',
                owner: analysis.owner,
                repo: analysis.repo,
                pageUrl: analysis.pageUrl,
                result
              }}
            />
            <button
              type="button"
              onClick={onReanalyze}
              title="Re-analyze Issue"
              aria-label="Re-analyze Issue"
              className="geist-focus p-1 rounded bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-[#8F8F8F] hover:text-[#EDEDED] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        <h1 className="text-[14px] leading-snug font-medium tracking-[-0.02em] text-[#EDEDED] selectable-text">
          {result.title}
        </h1>
      </div>

      {/* Core Problem */}
      <section className="rounded-lg bg-[#111111] border border-[#242424] border-l-2 border-l-[#EDEDED] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          CORE PROBLEM
        </div>
        <p className="text-xs text-[#A1A1AA] leading-relaxed">{result.core_problem}</p>
      </section>

      {/* Workarounds & Solutions */}
      <section className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          WORKAROUNDS &amp; SOLUTIONS
        </div>
        {result.workarounds_or_solutions.length === 0 ? (
          <div className="rounded-lg border border-[#242424] bg-[#111111] px-3 py-2.5 flex items-center gap-2 selectable-text">
            <Wrench className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
            <span className="text-xs text-[#8F8F8F]">
              No workarounds or fixes have been posted yet.
            </span>
          </div>
        ) : (
          <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
            {result.workarounds_or_solutions.map((item, idx) => (
              <div key={idx} className="px-3 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#EDEDED]">{item.title}</span>
                  {item.confirmed_working && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#071A0E] border border-[#22C55E]/40 font-mono text-[9px] uppercase tracking-wider text-[#22C55E] shrink-0">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      <span>CONFIRMED</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">{item.plain_steps}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Key Perspectives */}
      <section className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          KEY PERSPECTIVES
        </div>
        <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
          {result.key_perspectives.map((item, idx) => (
            <div key={idx} className="px-3 py-2 space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EDEDED]">
                <MessageSquare className="w-3 h-3 text-[#71717A] shrink-0" />
                <span>{item.viewpoint}</span>
              </div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">{item.summary}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Current Status Summary */}
      <section className="rounded-lg bg-[#111111] border border-[#242424] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          WHERE THINGS STAND
        </div>
        <p className="text-xs text-[#EDEDED] leading-relaxed">
          {result.current_status_summary}
        </p>
      </section>

      {/* Jargon Translator */}
      <JargonGlossary terms={result.jargon_translator} />
    </div>
  )
}
