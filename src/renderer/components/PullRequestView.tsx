import { AlertTriangle, CheckCircle2, ExternalLink, FileCode2, RefreshCw } from 'lucide-react'
import type { AnalyzePullRequestSuccess } from '../../shared/types'
import { AgentExportMenu } from './AgentExportMenu'
import { JargonGlossary } from './JargonGlossary'

interface PullRequestViewProps {
  analysis: AnalyzePullRequestSuccess
  onReanalyze: () => void
  onOpenExternal: (url: string) => void
}

const STATE_BADGE_STYLES: Record<
  AnalyzePullRequestSuccess['result']['state_label'],
  string
> = {
  Merged: 'bg-[#161616] border-[#EDEDED]/35 text-[#EDEDED]',
  Open: 'bg-[#071A0E] border-[#22C55E]/40 text-[#4ADE80]',
  Closed: 'bg-[#1A0808] border-[#FF4545]/40 text-[#FF8080]',
  Draft: 'bg-[#111111] border-[#3F3F46] text-[#A1A1AA]'
}

const RISK_SEVERITY_STYLES: Record<
  'low' | 'medium' | 'high',
  { badge: string; label: string }
> = {
  low: {
    badge: 'bg-[#071A0E] border-[#22C55E]/40 text-[#22C55E]',
    label: 'LOW'
  },
  medium: {
    badge: 'bg-[#1A1205] border-[#F5A623]/40 text-[#F5A623]',
    label: 'MEDIUM'
  },
  high: {
    badge: 'bg-[#1A0808] border-[#FF4545]/40 text-[#FF4545]',
    label: 'HIGH'
  }
}

export function PullRequestView({
  analysis,
  onReanalyze,
  onOpenExternal
}: PullRequestViewProps) {
  const { result } = analysis

  const buildFileUrl = (filePath: string): string => {
    const clean = filePath.replace(/^\/+/, '')
    const encoded = clean.split('/').map(encodeURIComponent).join('/')
    return `https://github.com/${analysis.owner}/${analysis.repo}/blob/HEAD/${encoded}`
  }

  return (
    <div className="space-y-3 pb-1">
      {/* Header & Title Block */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onOpenExternal(analysis.pageUrl)}
            className="geist-focus min-w-0 inline-flex items-center gap-1 font-mono text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors truncate cursor-pointer rounded"
          >
            <span className="truncate">
              {analysis.owner}/{analysis.repo} #{analysis.prNumber}
            </span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <span
              className={`px-1.5 py-0.5 rounded border font-mono text-[9px] uppercase tracking-wider ${STATE_BADGE_STYLES[result.state_label]}`}
            >
              {result.state_label}
            </span>
            {analysis.isLargePr && (
              <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#A1A1AA]">
                LARGE PR
              </span>
            )}
            {analysis.cached && (
              <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#71717A]">
                CACHED
              </span>
            )}
            <AgentExportMenu
              input={{
                kind: 'pull_request',
                owner: analysis.owner,
                repo: analysis.repo,
                pageUrl: analysis.pageUrl,
                result
              }}
            />
            <button
              type="button"
              onClick={onReanalyze}
              title="Re-analyze Pull Request"
              aria-label="Re-analyze Pull Request"
              className="geist-focus p-1 rounded bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-[#8F8F8F] hover:text-[#EDEDED] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        <div className="space-y-1 selectable-text">
          <h1 className="text-xs font-semibold tracking-[-0.02em] text-[#A1A1AA]">
            {result.title}
          </h1>
          <p className="text-[14px] leading-snug font-medium tracking-[-0.02em] text-[#EDEDED]">
            {result.one_liner}
          </p>
        </div>
      </div>

      {/* Why It Matters */}
      <section className="rounded-lg bg-[#111111] border border-[#242424] border-l-2 border-l-[#EDEDED] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          WHY IT MATTERS
        </div>
        <p className="text-xs text-[#A1A1AA] leading-relaxed">{result.why_it_matters}</p>
      </section>

      {/* What Changed */}
      <section className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          WHAT CHANGED
        </div>
        <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
          {result.what_changed.map((change, idx) => (
            <div key={idx} className="px-3 py-2 space-y-1.5">
              <div className="text-xs font-semibold text-[#EDEDED]">{change.area}</div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">{change.plain_summary}</p>
              {change.files.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {change.files.map((filePath) => (
                    <button
                      key={filePath}
                      type="button"
                      onClick={() => onOpenExternal(buildFileUrl(filePath))}
                      title={`Open ${filePath} on GitHub`}
                      className="geist-focus inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#000000] border border-[#262626] hover:border-[#52525B] font-mono text-[10px] text-[#A1A1AA] hover:text-[#EDEDED] transition-colors cursor-pointer max-w-full"
                    >
                      <FileCode2 className="w-2.5 h-2.5 text-[#71717A] shrink-0" />
                      <span className="truncate">{filePath}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Risk Flags */}
      <section className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          RISK FLAGS
        </div>
        {result.risk_flags.length === 0 ? (
          <div className="rounded-lg border border-[#242424] bg-[#111111] px-3 py-2.5 flex items-center gap-2 selectable-text">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
            <span className="text-xs text-[#A1A1AA]">No major risks flagged</span>
          </div>
        ) : (
          <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
            {result.risk_flags.map((risk, idx) => {
              const style = RISK_SEVERITY_STYLES[risk.severity]
              return (
                <div key={idx} className="px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="w-3 h-3 text-[#A1A1AA] shrink-0" />
                      <span className="text-xs font-semibold text-[#EDEDED] truncate">
                        {risk.title}
                      </span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono text-[9px] uppercase tracking-wider shrink-0 ${style.badge}`}
                    >
                      {style.label}
                    </span>
                  </div>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed">{risk.explanation}</p>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Verdict */}
      <section className="rounded-lg bg-[#111111] border border-[#242424] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          BOTTOM LINE
        </div>
        <p className="text-xs text-[#EDEDED] leading-relaxed">{result.verdict}</p>
      </section>

      {/* Jargon Translator */}
      <JargonGlossary terms={result.jargon_translator} />
    </div>
  )
}
