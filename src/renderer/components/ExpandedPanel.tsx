import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  KeyRound,
  Minus,
  Pin,
  PinOff,
  RefreshCw,
  Settings,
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
import { MermaidDiagram, MermaidViewerOverlay } from './MermaidDiagram'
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
  const [viewerSvg, setViewerSvg] = useState<string | null>(null)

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

  useEffect(() => {
    if (activeRepo && activeRepo.normalizedUrl !== dismissedBannerRepoUrl) {
      setDismissedBannerRepoUrl(null)
    }
  }, [activeRepo, dismissedBannerRepoUrl])

  const openExternal = (url: string) => {
    void window.repoLens.openExternal(url)
  }

  const handleOpenViewer = (svgMarkup: string) => {
    setViewerSvg(svgMarkup)
    void window.repoLens.setDiagramViewerOpen(true)
  }

  const handleCloseViewer = () => {
    setViewerSvg(null)
    void window.repoLens.setDiagramViewerOpen(false)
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
    setProgress({ stage: 'parsing', message: 'Connecting to GitHub' })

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
    <div className="relative w-full h-full p-1.5">
      <div className="w-full h-full rounded-xl bg-[#0A0A0A] border border-white/12 shadow-[0_20px_48px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-[#EDEDED]">
        {/* Pure Black Draggable Header Bar (38px) */}
        <header className="app-drag h-[38px] flex items-center justify-between px-3 bg-[#000000] border-b border-[#242424] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-[#FFFFFF] shrink-0"
            >
              <path
                d="M12 4L20 18.5H4L12 4Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="14" r="2" fill="currentColor" />
            </svg>
            <span className="text-xs font-semibold tracking-[-0.02em] text-[#EDEDED] truncate">
              RepoLens
            </span>

            {analysis && !isLoading && (
              <div className="app-no-drag flex items-center gap-1 min-w-0">
                <span className="text-[#3F3F46] font-mono text-[11px]">/</span>
                <button
                  type="button"
                  onClick={() => {
                    if (viewerSvg) {
                      handleCloseViewer()
                    }
                    setAnalysis(null)
                    setError(null)
                    refreshHistory()
                  }}
                  title="Back to Home"
                  aria-label="Back to Home"
                  className="geist-focus inline-flex items-center gap-1 px-1 py-0.5 rounded text-[11px] text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Back</span>
                </button>
              </div>
            )}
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
              className={`geist-focus w-6 h-6 rounded flex items-center justify-center transition-colors cursor-pointer ${
                isPinned
                  ? 'bg-[#242424] text-[#EDEDED]'
                  : 'text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616]'
              }`}
            >
              {isPinned ? (
                <Pin className="w-3 h-3 fill-[#EDEDED]" />
              ) : (
                <PinOff className="w-3 h-3" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Settings (Gemini API Key)"
              aria-label="Open settings"
              className={`geist-focus w-6 h-6 rounded flex items-center justify-center transition-colors cursor-pointer ${
                showMissingKeyBanner
                  ? 'bg-[#1A1205] text-[#F5A623] border border-[#F5A623]/40'
                  : 'text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616]'
              }`}
            >
              <Settings className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={onCollapse}
              title="Collapse to floating pill"
              aria-label="Collapse panel"
              className="geist-focus w-6 h-6 rounded flex items-center justify-center text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616] transition-colors cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
          </div>
        </header>

        {/* Non-intrusive New Repo Detected Banner */}
        {showNewRepoBanner && activeRepo && (
          <div className="px-3 py-1.5 bg-[#111111] border-b border-[#242424] flex items-center justify-between gap-2 shrink-0">
            <p className="text-[11px] text-[#A1A1AA] truncate">
              <span className="font-mono font-medium text-[#EDEDED]">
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
                className="geist-focus px-2 py-0.5 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] text-[10px] font-medium text-[#000000] transition-all cursor-pointer"
              >
                Switch &amp; Summarize
              </button>
              <button
                type="button"
                onClick={() => setDismissedBannerRepoUrl(activeRepo.normalizedUrl)}
                aria-label="Dismiss new repo banner"
                className="geist-focus p-0.5 rounded text-[#71717A] hover:text-[#EDEDED] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content Area */}
        <main className="flex-1 overflow-y-auto custom-scrollbar flex flex-col">
          <div className="p-3.5 space-y-3 flex-1">
            {showMissingKeyBanner && (
              <div className="rounded-lg bg-[#1A1205] border border-[#F5A623]/40 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <KeyRound className="w-4 h-4 text-[#F5A623] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-[#F5A623]">
                      Gemini API Key Required
                    </h3>
                    <p className="text-xs text-[#EDEDED]/90 leading-relaxed">
                      Add your Gemini API Key to start summarizing repositories.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-6">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="geist-focus px-3 py-1.5 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#000000] text-xs font-medium transition-colors cursor-pointer"
                  >
                    Open Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => openExternal('https://aistudio.google.com/apikey')}
                    className="geist-focus inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-xs text-[#EDEDED] transition-colors cursor-pointer"
                  >
                    <span>Get API Key</span>
                    <ExternalLink className="w-3 h-3 text-[#71717A]" />
                  </button>
                </div>
              </div>
            )}

            {isLoading && <LoadingProgress progress={progress} />}

            {error && !isLoading && (
              <div className="rounded-lg bg-[#1A0808] border border-[#FF4545]/40 p-3.5 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#FF4545] shrink-0 mt-0.5" />
                  <p className="text-xs text-[#EDEDED] leading-relaxed selectable-text">
                    {error.message}
                  </p>
                </div>

                <div className="flex items-center gap-2 pl-6">
                  {error.code === 'LLM_ERROR' && lastRequestedUrl && (
                    <button
                      type="button"
                      onClick={() => void runAnalysis(lastRequestedUrl, true)}
                      className="geist-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] text-xs font-medium text-[#000000] cursor-pointer"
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
                      className="geist-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#111111] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-xs font-medium text-[#EDEDED] cursor-pointer"
                    >
                      <Settings className="w-3 h-3" />
                      <span>Open Settings</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    className="geist-focus px-2.5 py-1.5 rounded-[6px] bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-xs text-[#A1A1AA] hover:text-[#EDEDED] cursor-pointer"
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            {!isLoading && !analysis && !error && (
              <div className="space-y-3.5">
                {/* Vercel Hero Card */}
                <section className="vercel-grid-surface rounded-lg bg-[#0A0A0A] border border-[#242424] p-3.5">
                  <div className="relative z-10 space-y-2.5">
                    {activeRepo ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#000000] border border-[#242424] font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse" />
                            <span>ACTIVE IN BROWSER</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => openExternal(activeRepo.normalizedUrl)}
                            title="Open repository on GitHub"
                            className="geist-focus p-1 rounded text-[#71717A] hover:text-[#0070F3] transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          <h2 className="font-mono text-[15px] tracking-[-0.02em] leading-snug truncate">
                            <span className="text-[#71717A] font-normal">
                              {activeRepo.owner} /{' '}
                            </span>
                            <span className="text-[#FFFFFF] font-semibold">
                              {activeRepo.repo}
                            </span>
                          </h2>
                          <p className="text-xs text-[#A0A0A0] leading-relaxed">
                            Generate a plain-English guide, analogy, and flow diagram.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void runAnalysis(activeRepo.normalizedUrl, false)}
                          className="geist-focus w-full py-2 px-3 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] text-xs font-medium text-[#000000] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <span>Summarize Repository</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <div className="py-1.5 space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#000000] border border-[#242424] font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#3F3F46]" />
                          <span>STANDBY</span>
                        </span>
                        <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-[#EDEDED]">
                          No GitHub repository tab active
                        </h2>
                        <p className="text-xs text-[#8F8F8F] leading-relaxed">
                          Open any public GitHub repository in your browser, or select a recent
                          summary below.
                        </p>
                      </div>
                    )}
                  </div>
                </section>

                {/* Recent Repos List (Vercel hairline container) */}
                {history.length > 0 && (
                  <section className="space-y-1.5">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                      RECENT REPOSITORIES
                    </div>
                    <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] max-h-[195px] overflow-y-auto custom-scrollbar">
                      {history.map((item) => (
                        <div
                          key={item.cacheKey}
                          className="group relative flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#161616] active:bg-[#1C1C1C] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => void handleLoadHistoryItem(item)}
                            className="geist-focus flex-1 min-w-0 text-left cursor-pointer rounded"
                          >
                            <div className="font-mono text-xs font-medium text-[#EDEDED] truncate">
                              {item.owner}/{item.repo}
                            </div>
                            <div className="text-[11px] text-[#8F8F8F] truncate mt-0.5">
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
                            className="geist-focus opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-[#71717A] hover:text-[#FF4545] hover:bg-[#242424] transition-opacity cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {!isLoading && analysis && (
              <div className="space-y-3 pb-1">
                {/* Results Header & One-Liner Hero */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        openExternal(`https://github.com/${analysis.owner}/${analysis.repo}`)
                      }
                      className="geist-focus inline-flex items-center gap-1 font-mono text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors truncate cursor-pointer rounded"
                    >
                      <span className="truncate">
                        {analysis.owner}/{analysis.repo}
                      </span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#A1A1AA]">
                        {analysis.analysisMode === 'map_only' ? 'MAP' : 'FULL'}
                      </span>
                      {analysis.cached && (
                        <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#71717A]">
                          CACHED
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
                        title="Re-analyze"
                        aria-label="Re-analyze repository"
                        className="geist-focus p-1 rounded bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] text-[#8F8F8F] hover:text-[#EDEDED] transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 selectable-text">
                    <h1 className="text-xs font-semibold tracking-[-0.02em] text-[#A1A1AA]">
                      {analysis.result.project_name}
                    </h1>
                    <p className="text-[14px] leading-snug font-medium tracking-[-0.02em] text-[#EDEDED]">
                      {analysis.result.one_liner}
                    </p>
                  </div>
                </div>

                {/* Everyday Analogy Callout (left-accented) */}
                <section className="rounded-lg bg-[#111111] border border-[#242424] border-l-2 border-l-[#EDEDED] p-3 space-y-1 selectable-text">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    ANALOGY
                  </div>
                  <h3 className="text-xs font-semibold text-[#EDEDED]">
                    {analysis.result.everyday_analogy.title}
                  </h3>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed">
                    {analysis.result.everyday_analogy.explanation}
                  </p>
                </section>

                {/* Who Is This For */}
                <section className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    WHO IS THIS FOR
                  </div>
                  <div className="flex flex-wrap gap-1.5 selectable-text">
                    {analysis.result.who_is_this_for.map((persona, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-full bg-[#111111] border border-[#262626] text-[11px] text-[#A1A1AA]"
                      >
                        {persona}
                      </span>
                    ))}
                  </div>
                </section>

                {/* Key Capabilities */}
                <section className="space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    KEY CAPABILITIES
                  </div>
                  <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] selectable-text">
                    {analysis.result.key_capabilities.map((cap, idx) => (
                      <div key={idx} className="px-3 py-2">
                        <div className="text-xs font-semibold text-[#EDEDED]">{cap.title}</div>
                        <div className="text-xs text-[#A1A1AA] leading-relaxed mt-0.5">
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

                {/* Mermaid Diagram */}
                <MermaidDiagram
                  code={analysis.result.mermaid_diagram}
                  onOpenViewer={handleOpenViewer}
                />

                {/* Jargon Translator */}
                <JargonGlossary terms={analysis.result.jargon_translator} />
              </div>
            )}
          </div>

          {/* Docked Q&A Footer on #000000 */}
          {!isLoading && analysis && (
            <RepoChatBar
              owner={analysis.owner}
              repo={analysis.repo}
              commitSha={analysis.commitSha}
            />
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

      {viewerSvg && (
        <MermaidViewerOverlay svgMarkup={viewerSvg} onClose={handleCloseViewer} />
      )}
    </div>
  )
}
