import { CheckCircle2, Loader2 } from 'lucide-react'
import type { AnalysisProgressEvent, AnalysisProgressStage } from '../../shared/types'

interface LoadingProgressProps {
  progress: AnalysisProgressEvent | null
}

const STAGES: { key: AnalysisProgressStage; label: string }[] = [
  { key: 'parsing', label: 'Validating GitHub repository link' },
  { key: 'metadata', label: 'Checking repository & latest commit' },
  { key: 'files', label: 'Selecting & reading key source files' },
  { key: 'synthesizing', label: 'Writing plain-English walkthrough' }
]

export function LoadingProgress({ progress }: LoadingProgressProps) {
  const activeStage = progress?.stage ?? 'parsing'
  const activeIndex = Math.max(
    0,
    STAGES.findIndex((s) => s.key === activeStage)
  )

  return (
    <div className="rounded-xl bg-slate-800/70 border border-slate-700/70 p-4 space-y-3">
      <div className="flex items-center gap-2.5 text-sm font-medium text-indigo-300">
        <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
        <span>{progress?.message ?? 'Starting analysis...'}</span>
      </div>

      <div className="space-y-2 pt-1">
        {STAGES.map((stage, idx) => {
          const isDone = idx < activeIndex
          const isCurrent = idx === activeIndex
          return (
            <div key={stage.key} className="flex items-center gap-2.5 text-xs">
              {isDone ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : isCurrent ? (
                <span className="w-3.5 h-3.5 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin shrink-0" />
              ) : (
                <span className="w-3.5 h-3.5 rounded-full border border-slate-600 shrink-0" />
              )}
              <span
                className={
                  isDone
                    ? 'text-slate-300'
                    : isCurrent
                      ? 'text-white font-medium'
                      : 'text-slate-500'
                }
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
