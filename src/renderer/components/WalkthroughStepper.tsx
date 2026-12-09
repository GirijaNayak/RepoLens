import { CheckCircle2, ExternalLink, FileCode2 } from 'lucide-react'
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
    <section className="space-y-3">
      <div className="font-mono text-[11px] uppercase tracking-wider text-[#71717A]">
        STEP-BY-STEP WALKTHROUGH
      </div>

      <div className="rounded-lg bg-[#111111] border border-[#242424] p-3 space-y-1 selectable-text">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
          SCENARIO
        </div>
        <p className="text-xs text-[#EDEDED] leading-relaxed">{walkthrough.scenario}</p>
      </div>

      {/* Vercel deployment-log timeline */}
      <div className="relative pl-6 space-y-2.5">
        {/* Continuous vertical 1px rail */}
        <div
          aria-hidden="true"
          className="absolute left-[11px] top-3 bottom-3 w-px bg-[#242424]"
        />

        {walkthrough.steps.map((step, index) => {
          const hasSourceFile = Boolean(step.source_file && step.source_file.trim().length > 0)
          const sourceUrl = hasSourceFile
            ? buildBlobUrl(owner, repo, defaultBranch, step.source_file)
            : ''
          const stepLabel = String(step.step_number).padStart(2, '0')

          return (
            <div key={`${step.step_number}-${index}`} className="relative">
              {/* Circular monospace step badge on rail */}
              <span className="absolute -left-6 top-2.5 w-[22px] h-[22px] rounded-full bg-[#000000] border border-[#333333] font-mono text-[10px] font-medium text-[#EDEDED] flex items-center justify-center">
                {stepLabel}
              </span>

              <div className="rounded-lg bg-[#111111] border border-[#242424] p-3 space-y-2 selectable-text">
                <h4 className="text-xs font-semibold tracking-[-0.01em] text-[#EDEDED] leading-snug">
                  {step.title}
                </h4>

                <div className="space-y-1.5 text-xs leading-relaxed">
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A] mr-1.5">
                      What happens:
                    </span>
                    <span className="text-[#EDEDED]">{step.what_happens}</span>
                  </div>
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A] mr-1.5">
                      Behind the scenes:
                    </span>
                    <span className="text-[#A1A1AA]">{step.behind_the_scenes}</span>
                  </div>
                </div>

                {hasSourceFile && (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenExternal(sourceUrl)}
                      title={`Open ${step.source_file} on GitHub`}
                      className="geist-focus inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#000000] border border-[#262626] hover:border-[#52525B] text-[11px] font-mono text-[#A1A1AA] hover:text-[#0070F3] transition-colors cursor-pointer max-w-full"
                    >
                      <FileCode2 className="w-3 h-3 shrink-0 text-[#71717A]" />
                      <span className="truncate">{step.source_file}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}

        {/* Final result anchored at bottom of timeline */}
        <div className="relative">
          <span className="absolute -left-6 top-2.5 w-[22px] h-[22px] rounded-full bg-[#000000] border border-[#242424] flex items-center justify-center">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
          </span>

          <div className="rounded-lg bg-[#111111] border border-[#242424] p-3 space-y-1 selectable-text">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#22C55E]">
              FINAL RESULT
            </div>
            <p className="text-xs text-[#EDEDED] leading-relaxed">{walkthrough.final_result}</p>
          </div>
        </div>
      </div>
    </section>
  )
}
