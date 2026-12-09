import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import type { RepoChatMessage } from '../../shared/types'

interface RepoChatBarProps {
  owner: string
  repo: string
  commitSha: string
}

const STARTER_QUESTIONS = [
  'What problem does this actually solve?',
  'Could a non-programmer use this?',
  'What are the main moving parts?'
]

export function RepoChatBar({ owner, repo, commitSha }: RepoChatBarProps) {
  const [isOpen, setIsOpen] = useState(true)
  const [messages, setMessages] = useState<RepoChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isAsking, setIsAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setMessages([])
    setInput('')
    setError(null)
    setIsAsking(false)
  }, [owner, repo, commitSha])

  useEffect(() => {
    if (messages.length > 0 || isAsking) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [messages.length, isAsking])

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim()
    if (!question || isAsking) return

    const priorHistory = messages
    const nextMessages: RepoChatMessage[] = [...priorHistory, { role: 'user', text: question }]
    setMessages(nextMessages)
    setInput('')
    setError(null)
    setIsAsking(true)

    try {
      const response = await window.repoLens.askRepoQuestion({
        owner,
        repo,
        question,
        history: priorHistory.slice(-6)
      })

      if (response.ok) {
        setMessages((prev) => [...prev, { role: 'model', text: response.answer }])
      } else {
        setError(response.message)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get an answer.')
    } finally {
      setIsAsking(false)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void sendQuestion(input)
  }

  return (
    <section className="border-t border-[#242424] bg-[#000000] shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="geist-focus w-full flex items-center justify-between px-3.5 py-2.5 bg-[#000000] hover:bg-[#0A0A0A] transition-colors cursor-pointer"
      >
        <span className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
          ASK ABOUT THIS REPO
        </span>
        {isOpen ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 text-[#71717A]" />
        )}
      </button>

      {isOpen && (
        <div className="px-3.5 pb-3.5 pt-0.5 space-y-2.5">
          {messages.length === 0 && (
            <div className="flex flex-wrap gap-1.5">
              {STARTER_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isAsking}
                  onClick={() => void sendQuestion(q)}
                  className="geist-focus text-left px-2.5 py-1 rounded-full bg-[#111111] border border-[#242424] hover:border-[#52525B] text-[11px] text-[#A1A1AA] hover:text-[#EDEDED] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {messages.length > 0 && (
            <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar pr-1">
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-lg px-2.5 py-1.5 text-xs leading-relaxed selectable-text ${
                      msg.role === 'user'
                        ? 'bg-[#EDEDED] text-[#000000] font-medium'
                        : 'bg-[#111111] border border-[#242424] text-[#EDEDED]'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}

              {isAsking && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 bg-[#111111] border border-[#242424] text-xs text-[#A1A1AA]">
                    <Loader2 className="w-3 h-3 animate-spin text-[#EDEDED]" />
                    <span>Thinking...</span>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}

          {error && (
            <div className="rounded-md bg-[#1A0808] border border-[#FF4545]/40 px-2.5 py-1.5 text-[11px] text-[#FF4545] selectable-text">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a follow-up question..."
              disabled={isAsking}
              className="flex-1 min-w-0 rounded-[6px] bg-[#0A0A0A] border border-[#262626] focus:border-[#EDEDED] focus:outline-none px-2.5 py-1.5 text-xs text-[#EDEDED] placeholder:text-[#71717A] disabled:opacity-60 transition-colors"
            />
            <button
              type="submit"
              disabled={isAsking || !input.trim()}
              aria-label="Send question"
              className="geist-focus w-7 h-7 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.98] disabled:opacity-40 text-[#000000] flex items-center justify-center transition-all cursor-pointer shrink-0"
            >
              {isAsking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowUp className="w-3.5 h-3.5" strokeWidth={2.2} />
              )}
            </button>
          </form>
        </div>
      )}
    </section>
  )
}
