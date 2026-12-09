import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import type { GitHubContextKind, RepoChatMessage } from '../../shared/types'

interface RepoChatBarProps {
  kind: GitHubContextKind
  owner: string
  repo: string
  contextKey: string
  sessionKey: string
}

const STARTER_QUESTIONS_BY_KIND: Record<GitHubContextKind, string[]> = {
  repo: [
    'What problem does this actually solve?',
    'Could a non-programmer use this?',
    'What are the main moving parts?'
  ],
  pull_request: [
    'What breaks if something goes wrong?',
    'Why was this change needed?',
    'Does this affect everyday users?'
  ],
  issue: [
    'Is there a safe workaround right now?',
    'Who is waiting on what?',
    'What is the root cause in plain English?'
  ],
  file: [
    'What would break if this file were deleted?',
    'Explain the main logic like I am 12',
    'How does other code talk to this file?'
  ]
}

const SECTION_LABEL_BY_KIND: Record<GitHubContextKind, string> = {
  repo: 'ASK ABOUT THIS REPO',
  pull_request: 'ASK ABOUT THIS PR',
  issue: 'ASK ABOUT THIS ISSUE',
  file: 'ASK ABOUT THIS FILE'
}

export function RepoChatBar({
  kind,
  owner,
  repo,
  contextKey,
  sessionKey
}: RepoChatBarProps) {
  const [isOpen, setIsOpen] = useState(true)
  const [messages, setMessages] = useState<RepoChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isAsking, setIsAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const starterQuestions = STARTER_QUESTIONS_BY_KIND[kind]

  useEffect(() => {
    setMessages([])
    setInput('')
    setError(null)
    setIsAsking(false)
  }, [owner, repo, contextKey, sessionKey])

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
        contextKey,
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
        className="geist-focus w-full flex items-center justify-between px-3 py-2 bg-[#000000] hover:bg-[#0A0A0A] transition-colors cursor-pointer"
      >
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
          {SECTION_LABEL_BY_KIND[kind]}
        </span>
        {isOpen ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 text-[#71717A]" />
        )}
      </button>

      {isOpen && (
        <div className="px-2.5 pb-2.5 pt-0.5 space-y-2">
          {messages.length === 0 && (
            <div className="flex flex-wrap gap-1">
              {starterQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isAsking}
                  onClick={() => void sendQuestion(q)}
                  className="geist-focus text-left px-2 py-0.5 rounded-full bg-[#111111] border border-[#242424] hover:border-[#52525B] text-[11px] text-[#A1A1AA] hover:text-[#EDEDED] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {messages.length > 0 && (
            <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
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
              className="flex-1 min-w-0 h-8 rounded-[6px] bg-[#0A0A0A] border border-[#262626] focus:border-[#EDEDED] focus:outline-none px-2.5 text-xs text-[#EDEDED] placeholder:text-[#71717A] disabled:opacity-60 transition-colors"
            />
            <button
              type="submit"
              disabled={isAsking || !input.trim()}
              aria-label="Send question"
              className="geist-focus w-8 h-8 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.98] disabled:opacity-40 text-[#000000] flex items-center justify-center transition-all cursor-pointer shrink-0"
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
