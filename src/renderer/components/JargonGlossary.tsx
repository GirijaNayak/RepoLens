import { BookA } from 'lucide-react'
import type { RepoAnalysisResult } from '../../shared/types'

interface JargonGlossaryProps {
  terms: RepoAnalysisResult['jargon_translator']
}

export function JargonGlossary({ terms }: JargonGlossaryProps) {
  if (terms.length === 0) return null

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
        <BookA className="w-3.5 h-3.5" />
        <span>Jargon Translator</span>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {terms.map((item, idx) => (
          <div
            key={`${item.term}-${idx}`}
            className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2 selectable-text"
          >
            <div className="text-xs font-semibold text-amber-200">{item.term}</div>
            <div className="text-xs text-slate-300 leading-relaxed mt-0.5">
              {item.plain_english}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
