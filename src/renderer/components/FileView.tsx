import { ArrowDownLeft, ArrowUpRight, ExternalLink, RefreshCw } from 'lucide-react'
import type { AnalyzeFileSuccess } from '../../shared/types'
import { AgentExportMenu } from './AgentExportMenu'
import { JargonGlossary } from './JargonGlossary'

interface FileViewProps {
  analysis: AnalyzeFileSuccess
  onReanalyze: () => void
  onOpenExternal: (url: string) => void
}

export function FileView({
  analysis,
  onReanalyze,
  onOpenExternal
}: FileViewProps) {
  const { result } = analysis

  return (
    <div className="space-y-3 pb-1">
      {/* Header & One-Liner */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onOpenExternal(analysis.pageUrl)}
            className="geist-focus min-w-0 inline-flex items-center gap-1 font-mono text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors truncate cursor-pointer rounded"
          >
            <span className="truncate">
              {analysis.owner}/{analysis.repo}
            </span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#A1A1AA]">
              FILE
            </span>
            {analysis.cached && (
              <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#71717A]">
                CACHED
              </span>
            )}
            <AgentExportMenu
              input={{
                kind: 'file',
                owner: analysis.owner,
                repo: analysis.repo,
                pageUrl: analysis.pageUrl,
                result
              }}
            />
            <button
              type="button"
              onClick={onReanalyze}
              title="Re-analyze File"
              aria-label="Re-analyze File"
              className="geist-focus p-1 rounded bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-[#8F8F8F] hover:text-[#EDEDED] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        <div className="space-y-1 selectable-text">
          <div className="font-mono text-[11px] text-[#71717A] truncate" title={result.file_path}>
            {result.file_path}
          </div>
          <p className="text-[14px] leading-snug font-medium tracking-[-0.02em] text-[#EDEDED]">
            {result.one_liner}
          </p>
        </div>
      </div>

      {/* How It Fits in Project */}
      <section className="rounded-lg bg-[#111111] border border-[#242424] border-l-2 border-l-[#EDEDED] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          HOW IT FITS IN THE PROJECT
        </div>
        <p className="text-xs text-[#A1A1AA] leading-relaxed">{result.how_it_fits_in_project}</p>
      </section>

      {/* Everyday Analogy */}
      <section className="rounded-lg bg-[#111111] border border-[#242424] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          ANALOGY
        </div>
        <h3 className="text-xs font-semibold text-[#EDEDED]">
          {result.everyday_analogy.title}
        </h3>
        <p className="text-xs text-[#A1A1AA] leading-relaxed">
          {result.everyday_analogy.explanation}
        </p>
      </section>

      {/* Key Parts */}
      <section className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          KEY PARTS
        </div>
        <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
          {result.key_parts.map((part, idx) => (
            <div key={idx} className="px-3 py-2 space-y-0.5">
              <div className="font-mono text-[11px] font-medium text-[#EDEDED] truncate">
                {part.name}
              </div>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">{part.plain_explanation}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Connections */}
      <section className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          CONNECTIONS
        </div>
        <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
          <div className="px-3 py-2 space-y-1">
            <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
              <ArrowDownLeft className="w-3 h-3 text-[#A1A1AA]" />
              <span>RELIES ON</span>
            </div>
            {result.connections.relies_on.length === 0 ? (
              <p className="text-xs text-[#8F8F8F]">Standalone — no external inputs listed.</p>
            ) : (
              <ul className="space-y-0.5">
                {result.connections.relies_on.map((dep, idx) => (
                  <li key={idx} className="text-xs text-[#A1A1AA] leading-relaxed">
                    • {dep}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="px-3 py-2 space-y-1">
            <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
              <ArrowUpRight className="w-3 h-3 text-[#A1A1AA]" />
              <span>PRODUCES / SERVES</span>
            </div>
            {result.connections.produces_or_serves.length === 0 ? (
              <p className="text-xs text-[#8F8F8F]">Internal helper.</p>
            ) : (
              <ul className="space-y-0.5">
                {result.connections.produces_or_serves.map((out, idx) => (
                  <li key={idx} className="text-xs text-[#A1A1AA] leading-relaxed">
                    • {out}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Jargon Translator */}
      <JargonGlossary terms={result.jargon_translator} />
    </div>
  )
}
