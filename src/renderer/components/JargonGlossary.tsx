import type { RepoAnalysisResult } from '../../shared/types'

interface JargonGlossaryProps {
  terms: RepoAnalysisResult['jargon_translator']
}

export function JargonGlossary({ terms }: JargonGlossaryProps) {
  if (terms.length === 0) return null

  return (
    <section className="space-y-1.5">
      <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
        JARGON TRANSLATOR
      </div>

      <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
        {terms.map((item, idx) => (
          <div key={`${item.term}-${idx}`} className="py-2 px-3 space-y-0.5">
            <div className="font-mono text-xs font-medium text-[#EDEDED]">{item.term}</div>
            <div className="text-xs text-[#A1A1AA] leading-relaxed">{item.plain_english}</div>
          </div>
        ))}
      </div>
    </section>
  )
}
