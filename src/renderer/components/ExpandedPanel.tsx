import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Clock,
  ExternalLink,
  Globe,
  KeyRound,
  Layers,
  Lightbulb,
  Minus,
  Pin,
  PinOff,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
  X
} from 'lucide-react'
import type {
  AnalysisProgressEvent,
  AnalyzeRepoError,
  AnalyzeRepoSuccess,
  HistoryItem,
  ParsedRepoRef,
  SettingsStatus
} from '../../shared/types'
import { JargonGlossary } from './JargonGlossary'
import { LoadingProgress } from './LoadingProgress'
import { MermaidDiagram } from './MermaidDiagram'
import { RepoChatBar } from './RepoChatBar'
import { SettingsModal } from './SettingsModal'
import { WalkthroughStepper } from './WalkthroughStepper'

interface ExpandedPanelProps {
  isPinned: boolean
  activeRepo: ParsedRepoRef | null
  openSettingsSignal: number
  onCollapse: () => void
  onTogglePin: () => void
}

export function ExpandedPanel({
  isPinned,
  activeRepo,
  openSettingsSignal,
  onCollapse,
  onTogglePin
}: ExpandedPanelProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [progress, setProgress] = useState<AnalysisProgressEvent | null>(null)
  const [analysis, setAnalysis] = useState<AnalyzeRepoSuccess | null>(null)
  const [lastRequestedUrl, setLastRequestedUrl] = useState<string | null>(null)
  const [error, setError] = useState<AnalyzeRepoError | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsStatus, setSettingsStatus] = useState<SettingsStatus | null>(null)
  const [dismissedBannerRepoUrl, setDismissedBannerRepoUrl] = useState<string | null>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])

  const refreshHistory = () => {
    void window.repoLens.getHistory().then((items) => {
      setHistory(items)
    })
  }

  useEffect(() => {
    let mounted = true
    void window.repoLens.getSettings().then((status) => {
      if (mounted) {
        setSettingsStatus(status)
        if (!status.hasGeminiApiKey) {
          setSettingsOpen(true)
        }
      }
    })
    void window.repoLens.getHistory().then((items) => {
      if (mounted) {
        setHistory(items)
      }
    })

    const unsubscribe = window.repoLens.onAnalysisProgress((evt) => {
      setProgress(evt)
    })

    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (openSettingsSignal > 0) {
      setSettingsOpen(true)
    }
  }, [openSettingsSignal])

  // Clear banner dismissal if the user switches to yet another repo
  useEffect(() => {
    if (activeRepo && activeRepo.normalizedUrl !== dismissedBannerRepoUrl) {
      setDismissedBannerRepoUrl(null)
    }
  }, [activeRepo, dismissedBannerRepoUrl])

  const openExternal = (url: string) => {
    void window.repoLens.openExternal(url)
  }

  const runAnalysis = async (targetUrl: string, forceRefresh = false) => {
    if (settingsStatus && !settingsStatus.hasGeminiApiKey) {
      setError({
        ok: false,
        code: 'MISSING_API_KEY',
        message: 'Add your Gemini API Key to start summarizing repositories.'
      })
      setSettingsOpen(true)
      return
    }

    setLastRequestedUrl(targetUrl)
    setError(null)
    setIsLoading(true)
    setProgress({ stage: 'parsing', message: 'Checking repository link...' })

    try {
      const response = await window.repoLens.analyzeRepo({
        url: targetUrl,
        forceRefresh
      })

      if (response.ok) {
        setAnalysis(response)
        setError(null)
        refreshHistory()
      } else {
        setError(response)
        if (response.code === 'MISSING_API_KEY') {
          setSettingsOpen(true)
        }
      }
    } catch (err) {
      setError({
        ok: false,
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected error while analyzing repository.'
      })
    } finally {
      setIsLoading(false)
      setProgress(null)
    }
  }

  const handleLoadHistoryItem = async (item: HistoryItem) => {
    const loaded = await window.repoLens.loadCachedAnalysis(item.cacheKey)
    if (loaded) {
      setLastRequestedUrl(`https://github.com/${loaded.owner}/${loaded.repo}`)
      setError(null)
      setAnalysis(loaded)
    } else {
      refreshHistory()
    }
  }

  const handleDeleteHistoryItem = async (cacheKey: string) => {
    await window.repoLens.deleteHistoryItem(cacheKey)
    setHistory((prev) => prev.filter((item) => item.cacheKey !== cacheKey))
  }

  const isViewingDifferentRepo =
    Boolean(analysis && activeRepo) &&
    `${analysis?.owner.toLowerCase()}/${analysis?.repo.toLowerCase()}` !==
      `${activeRepo?.owner.toLowerCase()}/${activeRepo?.repo.toLowerCase()}`

  const showNewRepoBanner =
    isViewingDifferentRepo &&
    Boolean(activeRepo) &&
    activeRepo?.normalizedUrl !== dismissedBannerRepoUrl &&
    !isLoading

  const showMissingKeyBanner =
    settingsStatus !== null && !settingsStatus.hasGeminiApiKey && !settingsOpen

  return (
    <div className="relative w-full h-full p-2">
      <div className="w-full h-full rounded-2xl bg-slate-950/92 backdrop-blur-xl border border-slate-700/80 shadow-[0_20px_50px_rgba(2,6,23,0.75)] flex flex-col overflow-hidden text-slate-100">
        {/* Custom Draggable Titlebar */}
        <header className="app-drag flex items-center justify-between px-3.5 py-2.5 bg-slate-900/90 border-b border-slate-800/90 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-sm shrink-0">
              <BookOpen className="w-3.5 h-3.5 text-white" strokeWidth={2.3} />
            </div>
            <span className="text-xs font-semibold tracking-tight text-white truncate">
              RepoLens
            </span>
          </div>

          <div className="app-no-drag flex items-center gap-1">
            <button
              type="button"
              onClick={onTogglePin}
              title={
                isPinned
                  ? 'Pinned — stays visible across all tabs'
                  : 'Unpinned — auto-hides when you switch tabs'
              }
              aria-label={
                isPinned
                  ? 'Pinned — stays visible across all tabs'
                  : 'Unpinned — auto-hides when you switch tabs'
              }
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isPinned
                  ? 'text-cyan-300 bg-cyan-500/15 hover:bg-cyan-500/25'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Settings (Gemini API Key)"
              aria-label="Open settings"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                showMissingKeyBanner
                  ? 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onCollapse}
              title="Collapse to floating pill"
              aria-label="Collapse panel"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Non-intrusive banner when user switches browser tabs while reading another repo */}
        {showNewRepoBanner && activeRepo && (
          <div className="px-3.5 py-2 bg-indigo-500/15 border-b border-indigo-400/35 flex items-center justify-between gap-2 shrink-0">
            <p className="text-[11px] text-slate-200 truncate">
              Detected new repo:{' '}
              <span className="font-semibold text-white">
                {activeRepo.owner}/{activeRepo.repo}
              </span>
            </p>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDismissedBannerRepoUrl(activeRepo.normalizedUrl)
                  void runAnalysis(activeRepo.normalizedUrl, false)
                }}
                className="px-2 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-[11px] font-semibold text-white transition-colors cursor-pointer"
              >
                Summarize Now
              </button>
              <button
                type="button"
                onClick={() => setDismissedBannerRepoUrl(activeRepo.normalizedUrl)}
                aria-label="Dismiss new repo banner"
                className="p-1 rounded-md text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content Area */}
        <main className="flex-1 overflow-y-auto custom-scrollbar px-3.5 py-3 space-y-4">
          {showMissingKeyBanner && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <KeyRound className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold text-amber-200">
                    Gemini API Key Needed
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Add your Gemini API Key to start summarizing repositories.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Open Settings
                </button>
                <button
                  type="button"
                  onClick={() => openExternal('https://aistudio.google.com/apikey')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 transition-colors cursor-pointer"
                >
                  <span>Get API Key</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {isLoading && <LoadingProgress progress={progress} />}

          {error && !isLoading && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p className="text-xs text-rose-100 leading-relaxed selectable-text">
                  {error.message}
                </p>
              </div>

              <div className="flex items-center gap-2 pl-6">
                {error.code === 'LLM_ERROR' && lastRequestedUrl && (
                  <button
                    type="button"
                    onClick={() => void runAnalysis(lastRequestedUrl, true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-medium text-rose-100 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
                {(error.code === 'MISSING_API_KEY' ||
                  error.message.toLowerCase().includes('api key')) && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-white cursor-pointer"
                  >
                    <Settings className="w-3 h-3" />
                    <span>Open Settings</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>
          )}

          {!isLoading && !analysis && !error && (
            <div className="space-y-4">
              {/* Active Repository Card */}
              <section className="rounded-2xl bg-gradient-to-br from-indigo-500/15 via-slate-900 to-cyan-500/10 border border-indigo-400/35 p-4 space-y-3">
                {activeRepo ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-[11px] font-medium text-cyan-200">
                        <Globe className="w-3 h-3" />
                        <span>Active in browser</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => openExternal(activeRepo.normalizedUrl)}
                        title="Open on GitHub"
                        className="text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="text-base font-bold text-white font-mono truncate">
                        {activeRepo.owner}/{activeRepo.repo}
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Ready to translate this repository into plain English with a real-world
                        analogy, step-by-step story, and flow diagram.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void runAnalysis(activeRepo.normalizedUrl, false)}
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-xs font-semibold text-white shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Summarize This Repo</span>
                    </button>
                  </>
                ) : (
                  <div className="py-2 text-center space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center mx-auto">
                      <Globe className="w-5 h-5 text-cyan-300" />
                    </div>
                    <h2 className="text-sm font-semibold text-white">
                      No GitHub repository tab active
                    </h2>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Open any public GitHub repository in Chrome, Edge, Brave, Firefox, Arc,
                      Opera, or Vivaldi — or pick a recent summary below.
                    </p>
                  </div>
                )}
              </section>

              {/* Recent Repos History */}
              {history.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <Clock className="w-3 h-3" />
                    <span>Recent Repos</span>
                  </div>
                  <div className="space-y-1.5 max-h-[260px] overflow-y-auto custom-scrollbar pr-0.5">
                    {history.map((item) => (
                      <div
                        key={item.cacheKey}
                        className="group relative flex items-center justify-between gap-2 rounded-xl bg-slate-900/75 hover:bg-slate-800/85 border border-slate-800 hover:border-indigo-500/40 px-3 py-2 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => void handleLoadHistoryItem(item)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-cyan-300 truncate">
                            {item.owner}/{item.repo}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {item.oneLiner}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleDeleteHistoryItem(item.cacheKey)
                          }}
                          title="Remove from history"
                          aria-label={`Remove ${item.owner}/${item.repo} from history`}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-md text-slate-500 hover:text-rose-300 hover:bg-slate-700/70 transition-opacity cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {!isLoading && analysis && (
            <div className="space-y-4 pb-2">
              {/* Repo Metadata & Badges */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAnalysis(null)
                        setError(null)
                        refreshHistory()
                      }}
                      title="Back to Active Repo & Recent"
                      aria-label="Back to Active Repo & Recent"
                      className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openExternal(`https://github.com/${analysis.owner}/${analysis.repo}`)
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-cyan-300 hover:text-cyan-200 truncate cursor-pointer"
                    >
                      <span className="truncate">
                        {analysis.owner}/{analysis.repo}
                      </span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {analysis.analysisMode === 'map_only' && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-[10px] font-medium text-amber-200">
                        High-Level Map (Large Repo)
                      </span>
                    )}
                    {analysis.cached && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-medium text-slate-300">
                        Cached
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void runAnalysis(
                          `https://github.com/${analysis.owner}/${analysis.repo}`,
                          true
                        )
                      }
                      title="Re-analyze fresh from GitHub"
                      aria-label="Refresh repository analysis"
                      className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-gradient-to-br from-indigo-500/15 via-slate-900 to-cyan-500/10 border border-indigo-400/30 p-3.5 space-y-1.5 selectable-text">
                  <h1 className="text-base font-bold text-white leading-tight">
                    {analysis.result.project_name}
                  </h1>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {analysis.result.one_liner}
                  </p>
                </div>
              </div>

              {/* Everyday Analogy */}
              <section className="rounded-xl bg-slate-800/60 border border-slate-700/60 p-3.5 space-y-1.5 selectable-text">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-300">
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>Everyday Analogy</span>
                </div>
                <h3 className="text-xs font-semibold text-white">
                  {analysis.result.everyday_analogy.title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {analysis.result.everyday_analogy.explanation}
                </p>
              </section>

              {/* Who Is This For */}
              <section className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  <Users className="w-3.5 h-3.5" />
                  <span>Who Is This For?</span>
                </div>
                <div className="flex flex-wrap gap-1.5 selectable-text">
                  {analysis.result.who_is_this_for.map((persona, idx) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-100"
                    >
                      {persona}
                    </span>
                  ))}
                </div>
              </section>

              {/* Key Capabilities */}
              <section className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-300">
                  <Layers className="w-3.5 h-3.5" />
                  <span>What It Can Do</span>
                </div>
                <div className="space-y-1.5 selectable-text">
                  {analysis.result.key_capabilities.map((cap, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg bg-slate-800/50 border border-slate-700/50 px-3 py-2"
                    >
                      <div className="text-xs font-semibold text-white">{cap.title}</div>
                      <div className="text-xs text-slate-300 leading-relaxed mt-0.5">
                        {cap.plain_description}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Walkthrough Story */}
              <WalkthroughStepper
                walkthrough={analysis.result.walkthrough_example}
                owner={analysis.owner}
                repo={analysis.repo}
                defaultBranch={analysis.defaultBranch}
                onOpenExternal={openExternal}
              />

              {/* Mermaid Diagram (hides gracefully on bad syntax) */}
              <MermaidDiagram code={analysis.result.mermaid_diagram} />

              {/* Jargon Translator */}
              <JargonGlossary terms={analysis.result.jargon_translator} />

              {/* Plain-English Follow-Up Q&A */}
              <RepoChatBar
                owner={analysis.owner}
                repo={analysis.repo}
                commitSha={analysis.commitSha}
              />
            </div>
          )}
        </main>
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        initialSettings={settingsStatus}
        onClose={() => {
          setSettingsOpen(false)
          refreshHistory()
        }}
        onSaved={(updated) => {
          setSettingsStatus(updated)
          if (error?.code === 'MISSING_API_KEY' && updated.hasGeminiApiKey) {
            setError(null)
          }
        }}
        onOpenExternal={openExternal}
      />
    </div>
  )
}
