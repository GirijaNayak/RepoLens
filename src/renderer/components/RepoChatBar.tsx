import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, Loader2, MessageCircleQuestion, Send } from 'lucide-react'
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
      const response = await window.repoPlain.askRepoQuestion({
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
    <section className="rounded-xl bg-slate-900/85 border border-slate-700/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-800/70 hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
          <MessageCircleQuestion className="w-3.5 h-3.5" />
          <span>Ask a question about this repo</span>
        </div>
        {isOpen ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
        )}
      </button>

      {isOpen && (
        <div className="p-3 space-y-2.5">
          {messages.length === 0 && (
            <div className="flex flex-wrap gap-1.5">
              {STARTER_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isAsking}
                  onClick={() => void sendQuestion(q)}
                  className="text-left px-2.5 py-1 rounded-full bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 text-[11px] text-indigo-100 transition-colors cursor-pointer disabled:opacity-50"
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
                    className={`max-w-[88%] rounded-xl px-2.5 py-1.5 text-xs leading-relaxed selectable-text ${
                      msg.role === 'user'
                        ? 'bg-indigo-600/85 text-white'
                        : 'bg-slate-800 border border-slate-700/70 text-slate-200'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}

              {isAsking && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 bg-slate-800 border border-slate-700/70 text-xs text-slate-300">
                    <Loader2 className="w-3 h-3 animate-spin text-cyan-400" />
                    <span>Thinking in plain English...</span>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-2.5 py-1.5 text-[11px] text-rose-200 selectable-text">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask anything about how this works..."
              disabled={isAsking}
              className="flex-1 min-w-0 rounded-lg bg-slate-950/85 border border-slate-700 focus:border-indigo-500 focus:outline-none px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isAsking || !input.trim()}
              aria-label="Send question"
              className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
            >
              {isAsking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
            </button>
          </form>
        </div>
      )}
    </section>
  )
}
