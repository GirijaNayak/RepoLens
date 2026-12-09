import { ExternalLink, FileCode2, Flag, PlayCircle } from 'lucide-react'
import type { RepoAnalysisResult } from '../../shared/types'

interface WalkthroughStepperProps {
  walkthrough: RepoAnalysisResult['walkthrough_example']
  owner: string
  repo: string
  defaultBranch: string
  onOpenExternal: (url: string) => void
}

function buildBlobUrl(owner: string, repo: string, branch: string, filePath: string): string {
  const encodedPath = filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(branch)}/${encodedPath}`
}

export function WalkthroughStepper({
  walkthrough,
  owner,
  repo,
  defaultBranch,
  onOpenExternal
}: WalkthroughStepperProps) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-300">
        <PlayCircle className="w-3.5 h-3.5" />
        <span>How It Works — Step by Step</span>
      </div>

      <div className="rounded-xl bg-slate-800/60 border border-slate-700/60 p-3 selectable-text">
        <p className="text-xs text-slate-200 leading-relaxed">
          <span className="font-semibold text-cyan-300">Scenario: </span>
          {walkthrough.scenario}
        </p>
      </div>

      <div className="space-y-2">
        {walkthrough.steps.map((step, index) => {
          const hasSourceFile = Boolean(step.source_file && step.source_file.trim().length > 0)
          const sourceUrl = hasSourceFile
            ? buildBlobUrl(owner, repo, defaultBranch, step.source_file)
            : ''

          return (
            <div
              key={`${step.step_number}-${index}`}
              className="rounded-xl bg-slate-800/50 border border-slate-700/50 p-3 space-y-1.5 selectable-text"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold flex items-center justify-center shrink-0">
                    {step.step_number}
                  </span>
                  <h4 className="text-xs font-semibold text-white leading-snug">{step.title}</h4>
                </div>
              </div>

              <div className="pl-7 space-y-1 text-xs leading-relaxed">
                <p className="text-slate-200">
                  <span className="text-emerald-300 font-medium">You do: </span>
                  {step.what_happens}
                </p>
                <p className="text-slate-300">
                  <span className="text-violet-300 font-medium">Behind the scenes: </span>
                  {step.behind_the_scenes}
                </p>

                {hasSourceFile && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenExternal(sourceUrl)}
                      title={`Open ${step.source_file} on GitHub`}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-900/80 hover:bg-indigo-500/20 border border-slate-700 hover:border-indigo-400/50 text-[11px] text-cyan-300 hover:text-cyan-200 transition-colors cursor-pointer max-w-full"
                    >
                      <FileCode2 className="w-3 h-3 shrink-0" />
                      <span className="truncate font-mono">{step.source_file}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-80" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 flex items-start gap-2 selectable-text">
        <Flag className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
        <p className="text-xs text-emerald-100 leading-relaxed">
          <span className="font-semibold text-emerald-300">Final result: </span>
          {walkthrough.final_result}
        </p>
      </div>
    </section>
  )
}
