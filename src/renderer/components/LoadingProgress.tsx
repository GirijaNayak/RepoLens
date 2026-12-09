import { Check } from 'lucide-react'
import type { AnalysisProgressEvent, AnalysisProgressStage } from '../../shared/types'

interface LoadingProgressProps {
  progress: AnalysisProgressEvent | null
}

const STAGES: { key: AnalysisProgressStage; label: string }[] = [
  { key: 'parsing', label: 'Connecting to GitHub' },
  { key: 'metadata', label: 'Reading repository metadata' },
  { key: 'files', label: 'Filtering source tree' },
  { key: 'synthesizing', label: 'Synthesizing plain-English guide' }
]

export function LoadingProgress({ progress }: LoadingProgressProps) {
  const activeStage = progress?.stage ?? 'parsing'
  const activeIndex = Math.max(
    0,
    STAGES.findIndex((s) => s.key === activeStage)
  )

  return (
    <div className="rounded-lg bg-[#0A0A0A] border border-[#242424] p-4 space-y-3.5">
      <div className="flex items-center gap-2.5">
        <span className="w-3.5 h-3.5 rounded-full border-2 border-[#EDEDED] border-t-transparent animate-spin shrink-0" />
        <span className="font-mono text-xs font-medium text-[#EDEDED]">
          {progress?.message ?? 'Starting analysis'}
        </span>
      </div>

      <div className="border-t border-[#242424] pt-3 space-y-2.5">
        {STAGES.map((stage, idx) => {
          const isDone = idx < activeIndex
          const isCurrent = idx === activeIndex
          return (
            <div key={stage.key} className="flex items-center gap-2.5">
              {isDone ? (
                <span className="w-4 h-4 rounded-full bg-[#111111] border border-[#22C55E]/50 flex items-center justify-center shrink-0">
                  <Check className="w-2.5 h-2.5 text-[#22C55E]" strokeWidth={2.5} />
                </span>
              ) : isCurrent ? (
                <span className="w-4 h-4 rounded-full border-2 border-[#EDEDED] border-t-transparent animate-spin shrink-0" />
              ) : (
                <span className="w-4 h-4 rounded-full border border-[#242424] bg-[#000000] shrink-0" />
              )}
              <span
                className={`font-mono text-xs ${
                  isDone
                    ? 'text-[#A1A1AA]'
                    : isCurrent
                      ? 'text-[#EDEDED] font-medium'
                      : 'text-[#71717A]'
                }`}
              >
                {stage.label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
