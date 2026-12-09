import type { RepoAnalysisResult } from '../../shared/types'

interface JargonGlossaryProps {
  terms: RepoAnalysisResult['jargon_translator']
}

export function JargonGlossary({ terms }: JargonGlossaryProps) {
  if (terms.length === 0) return null

  const isOdd = terms.length % 2 === 1

  return (
    <section className="space-y-2">
      <div className="font-mono text-[11px] uppercase tracking-wider text-[#71717A]">
        JARGON TRANSLATOR
      </div>

      <div className="grid grid-cols-2 gap-px bg-[#242424] border border-[#242424] rounded-lg overflow-hidden selectable-text">
        {terms.map((item, idx) => {
          const spanFull = isOdd && idx === terms.length - 1
          return (
            <div
              key={`${item.term}-${idx}`}
              className={`bg-[#111111] p-3 space-y-1 ${spanFull ? 'col-span-2' : ''}`}
            >
              <div className="font-mono text-xs font-medium text-[#EDEDED]">{item.term}</div>
              <div className="text-[11px] text-[#A1A1AA] leading-relaxed">
                {item.plain_english}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
