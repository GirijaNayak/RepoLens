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
  AnalyzeContextSuccess,
  AnalyzeRepoError,
  GitHubContextKind,
  GitHubPageContext,
  HistoryItem,
  SettingsStatus
} from '../../shared/types'
import { createRepoContext } from '../../shared/types'
import { AgentExportMenu } from './AgentExportMenu'
import { FileView } from './FileView'
import { IssueView } from './IssueView'
import { JargonGlossary } from './JargonGlossary'
import { LoadingProgress } from './LoadingProgress'
import { MermaidDiagram, MermaidViewerOverlay } from './MermaidDiagram'
import { PullRequestView } from './PullRequestView'
import { RepoChatBar } from './RepoChatBar'
import { RepoHealthCard } from './RepoHealthCard'
import { SettingsModal } from './SettingsModal'
import { WalkthroughStepper } from './WalkthroughStepper'
import { isExtensionRuntime } from '../lib/runtime'

interface ExpandedPanelProps {
  isPinned: boolean
  activeContext: GitHubPageContext | null
  openSettingsSignal: number
  onCollapse: () => void
  onTogglePin: () => void
}

const HISTORY_KIND_BADGE: Record<GitHubContextKind, string> = {
  repo: 'REPO',
  pull_request: 'PR',
  issue: 'ISSUE',
  file: 'FILE'
}

export function ExpandedPanel({
  isPinned,
  activeContext,
  openSettingsSignal,
  onCollapse,
  onTogglePin
}: ExpandedPanelProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [progress, setProgress] = useState<AnalysisProgressEvent | null>(null)
  const [analysis, setAnalysis] = useState<AnalyzeContextSuccess | null>(null)
  const [lastRequestedContext, setLastRequestedContext] = useState<GitHubPageContext | null>(null)
  const [error, setError] = useState<AnalyzeRepoError | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsStatus, setSettingsStatus] = useState<SettingsStatus | null>(null)
  const [dismissedBannerContextKey, setDismissedBannerContextKey] = useState<string | null>(null)
  const isExtension = isExtensionRuntime()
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
        if (!status.hasApiKey) {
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
    if (activeContext && activeContext.contextKey !== dismissedBannerContextKey) {
      setDismissedBannerContextKey(null)
    }
  }, [activeContext, dismissedBannerContextKey])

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

  const runContextAnalysis = async (targetContext: GitHubPageContext, forceRefresh = false) => {
    if (settingsStatus && !settingsStatus.hasApiKey) {
      setError({
        ok: false,
        code: 'MISSING_API_KEY',
        message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
      })
      setSettingsOpen(true)
      return
    }

    setLastRequestedContext(targetContext)
    setError(null)
    setIsLoading(true)
    setProgress({ stage: 'parsing', message: 'Connecting to GitHub' })

    try {
      const response = await window.repoLens.analyzeContext({
        context: targetContext,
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
        message: err instanceof Error ? err.message : 'Unexpected error while analyzing page.'
      })
    } finally {
      setIsLoading(false)
      setProgress(null)
    }
  }

  const handleLoadHistoryItem = async (item: HistoryItem) => {
    const loaded = await window.repoLens.loadCachedAnalysis(item.cacheKey)
    if (loaded) {
      setLastRequestedContext(createRepoContext(loaded.owner, loaded.repo))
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

  const currentAnalysisKind: GitHubContextKind = analysis?.kind ?? 'repo'
  const currentAnalysisContextKey = analysis
    ? analysis.contextKey || `repo:${analysis.owner.toLowerCase()}/${analysis.repo.toLowerCase()}`
    : ''

  const isViewingDifferentContext =
    Boolean(analysis && activeContext) &&
    currentAnalysisContextKey !== activeContext?.contextKey

  const showNewRepoBanner =
    isViewingDifferentContext &&
    Boolean(activeContext) &&
    activeContext?.contextKey !== dismissedBannerContextKey &&
    !isLoading

  const buildContextFromAnalysis = (item: AnalyzeContextSuccess): GitHubPageContext => {
    const kind = item.kind ?? 'repo'
    if (kind === 'pull_request' && item.kind === 'pull_request') {
      return {
        kind: 'pull_request',
        owner: item.owner,
        repo: item.repo,
        normalizedRepoUrl: `https://github.com/${item.owner}/${item.repo}`,
        pageUrl: item.pageUrl,
        contextKey: item.contextKey,
        prNumber: item.prNumber
      }
    }
    if (kind === 'issue' && item.kind === 'issue') {
      return {
        kind: 'issue',
        owner: item.owner,
        repo: item.repo,
        normalizedRepoUrl: `https://github.com/${item.owner}/${item.repo}`,
        pageUrl: item.pageUrl,
        contextKey: item.contextKey,
        issueNumber: item.issueNumber
      }
    }
    if (kind === 'file' && item.kind === 'file') {
      return {
        kind: 'file',
        owner: item.owner,
        repo: item.repo,
        normalizedRepoUrl: `https://github.com/${item.owner}/${item.repo}`,
        pageUrl: item.pageUrl,
        contextKey: item.contextKey,
        ref: item.ref,
        filePath: item.filePath,
        rawBlobSegments: [item.ref, ...item.filePath.split('/').filter(Boolean)]
      }
    }
    return createRepoContext(item.owner, item.repo)
  }

  const getBannerMeta = (ctx: GitHubPageContext): { label: string; buttonLabel: string } => {
    if (ctx.kind === 'pull_request') {
      return {
        label: `PR #${ctx.prNumber} detected`,
        buttonLabel: 'Explain PR'
      }
    }
    if (ctx.kind === 'issue') {
      return {
        label: `Issue #${ctx.issueNumber} detected`,
        buttonLabel: 'Summarize'
      }
    }
    if (ctx.kind === 'file') {
      const fileName = (ctx.filePath ?? '').split('/').pop() || ctx.filePath || 'File'
      return {
        label: `${fileName} detected`,
        buttonLabel: 'Explain File'
      }
    }
    return {
      label: `${ctx.owner}/${ctx.repo}`,
      buttonLabel: 'Summarize Repo'
    }
  }

  const showMissingKeyBanner =
    settingsStatus !== null && !settingsStatus.hasApiKey && !settingsOpen

  return (
    <div className={isExtension ? 'relative w-full h-screen' : 'relative w-full h-full p-1.5'}>
      <div
        className={
          isExtension
            ? 'w-full h-full bg-[#0A0A0A] flex flex-col overflow-hidden text-[#EDEDED]'
            : 'w-full h-full rounded-xl bg-[#0A0A0A] border border-white/12 shadow-[0_20px_48px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-[#EDEDED]'
        }
      >
        {/* Pure Black Header Bar (38px) */}
        <header
          className={`${isExtension ? '' : 'app-drag '}h-[38px] flex items-center justify-between px-3 bg-[#000000] border-b border-[#242424] shrink-0`}
        >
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

          <div className={`${isExtension ? '' : 'app-no-drag '}flex items-center gap-1`}>
            {!isExtension && (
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
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Settings (AI Provider & API Key)"
              aria-label="Open settings"
              className={`geist-focus w-6 h-6 rounded flex items-center justify-center transition-colors cursor-pointer ${
                showMissingKeyBanner
                  ? 'bg-[#1A1205] text-[#F5A623] border border-[#F5A623]/40'
                  : 'text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616]'
              }`}
            >
              <Settings className="w-3 h-3" />
            </button>

            {!isExtension && (
              <button
                type="button"
                onClick={onCollapse}
                title="Collapse to floating pill"
                aria-label="Collapse panel"
                className="geist-focus w-6 h-6 rounded flex items-center justify-center text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616] transition-colors cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
            )}
          </div>
        </header>

        {/* Non-intrusive Live Navigation Banner */}
        {showNewRepoBanner && activeContext && (() => {
          const meta = getBannerMeta(activeContext)
          return (
            <div className="px-3 py-1.5 bg-[#111111] border-b border-[#242424] flex items-center justify-between gap-2 shrink-0">
              <p className="text-[11px] font-mono font-medium text-[#EDEDED] truncate">
                {meta.label}
              </p>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDismissedBannerContextKey(activeContext.contextKey)
                    void runContextAnalysis(activeContext, false)
                  }}
                  className="geist-focus px-2 py-0.5 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] text-[10px] font-medium text-[#000000] transition-all cursor-pointer"
                >
                  {meta.buttonLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedBannerContextKey(activeContext.contextKey)}
                  aria-label="Dismiss context banner"
                  className="geist-focus p-0.5 rounded text-[#71717A] hover:text-[#EDEDED] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )
        })()}

        {/* Scrollable Content Area */}
        <main className="flex-1 overflow-y-auto custom-scrollbar flex flex-col">
          <div className="p-3.5 space-y-3 flex-1">
            {showMissingKeyBanner && (
              <div className="rounded-lg bg-[#1A1205] border border-[#F5A623]/40 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <KeyRound className="w-4 h-4 text-[#F5A623] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-[#F5A623]">
                      API Key Needed
                    </h3>
                    <p className="text-xs text-[#EDEDED]/90 leading-relaxed">
                      Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.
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

                <div className="flex items-center flex-wrap gap-2 pl-6">
                  {error.code === 'BINARY_FILE' && lastRequestedContext && (
                    <button
                      type="button"
                      onClick={() =>
                        void runContextAnalysis(
                          createRepoContext(lastRequestedContext.owner, lastRequestedContext.repo),
                          false
                        )
                      }
                      className="geist-focus px-3 py-1.5 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] text-xs font-medium text-[#000000] cursor-pointer"
                    >
                      Summarize Whole Repo
                    </button>
                  )}
                  {error.code === 'LLM_ERROR' && lastRequestedContext && (
                    <button
                      type="button"
                      onClick={() => void runContextAnalysis(lastRequestedContext, true)}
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
                    {activeContext ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#000000] border border-[#242424] font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse" />
                            <span>
                              {activeContext.kind === 'pull_request'
                                ? `PULL REQUEST #${activeContext.prNumber}`
                                : activeContext.kind === 'issue'
                                  ? `ISSUE #${activeContext.issueNumber}`
                                  : activeContext.kind === 'file'
                                    ? 'CODE FILE'
                                    : 'REPOSITORY'}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => openExternal(activeContext.pageUrl)}
                            title="Open page on GitHub"
                            className="geist-focus p-1 rounded text-[#71717A] hover:text-[#0070F3] transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>

                        {activeContext.kind === 'file' ? (
                          <div className="space-y-1">
                            <h2 className="font-mono text-[15px] tracking-[-0.02em] leading-snug text-[#FFFFFF] font-semibold truncate">
                              {(activeContext.filePath ?? '').split('/').pop() ||
                                activeContext.filePath}
                            </h2>
                            <p
                              className="font-mono text-[11px] text-[#8F8F8F] truncate"
                              title={activeContext.filePath}
                            >
                              {activeContext.filePath}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <h2 className="font-mono text-[15px] tracking-[-0.02em] leading-snug truncate">
                              <span className="text-[#71717A] font-normal">
                                {activeContext.owner} /{' '}
                              </span>
                              <span className="text-[#FFFFFF] font-semibold">
                                {activeContext.repo}
                              </span>
                            </h2>
                            <p className="text-xs text-[#A0A0A0] leading-relaxed">
                              {activeContext.kind === 'pull_request' ? (
                                <span className="font-mono text-[#EDEDED]">
                                  PR #{activeContext.prNumber}
                                </span>
                              ) : activeContext.kind === 'issue' ? (
                                <span className="font-mono text-[#EDEDED]">
                                  Issue #{activeContext.issueNumber}
                                </span>
                              ) : (
                                'Generate a plain-English guide, analogy, and flow diagram.'
                              )}
                            </p>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => void runContextAnalysis(activeContext, false)}
                            className="geist-focus w-full py-2 px-3 rounded-[6px] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] text-xs font-medium text-[#000000] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                          >
                            <span>
                              {activeContext.kind === 'pull_request'
                                ? 'Explain This PR'
                                : activeContext.kind === 'issue'
                                  ? 'Summarize Thread'
                                  : activeContext.kind === 'file'
                                    ? 'Explain This File'
                                    : 'Summarize Repository'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>

                          {activeContext.kind !== 'repo' && (
                            <button
                              type="button"
                              onClick={() =>
                                void runContextAnalysis(
                                  createRepoContext(activeContext.owner, activeContext.repo),
                                  false
                                )
                              }
                              className="geist-focus w-full py-1.5 px-3 rounded-[6px] bg-[#0A0A0A] hover:bg-[#161616] border border-[#242424] hover:border-[#3F3F46] text-[11px] font-medium text-[#A1A1AA] hover:text-[#EDEDED] transition-colors cursor-pointer"
                            >
                              Summarize Whole Repo
                            </button>
                          )}
                        </div>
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
                      RECENT SUMMARIES
                    </div>
                    <div className="rounded-lg border border-[#242424] bg-[#111111] divide-y divide-[#242424] max-h-[195px] overflow-y-auto custom-scrollbar">
                      {history.map((item) => {
                        const itemKind: GitHubContextKind = item.kind ?? 'repo'
                        const itemLabel = item.label || `${item.owner}/${item.repo}`
                        return (
                          <div
                            key={item.cacheKey}
                            className="group relative flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#161616] active:bg-[#1C1C1C] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => void handleLoadHistoryItem(item)}
                              className="geist-focus flex-1 min-w-0 text-left cursor-pointer rounded"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="px-1 py-0.5 rounded bg-[#000000] border border-[#242424] font-mono text-[9px] uppercase tracking-wider text-[#8F8F8F] shrink-0">
                                  {HISTORY_KIND_BADGE[itemKind]}
                                </span>
                                <span className="font-mono text-xs font-medium text-[#EDEDED] truncate">
                                  {itemLabel}
                                </span>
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
                              aria-label={`Remove ${itemLabel} from history`}
                              className="geist-focus opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-[#71717A] hover:text-[#FF4545] hover:bg-[#242424] transition-opacity cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}

            {!isLoading && analysis && analysis.kind === 'pull_request' && (
              <PullRequestView
                analysis={analysis}
                onReanalyze={() => void runContextAnalysis(buildContextFromAnalysis(analysis), true)}
                onOpenExternal={openExternal}
              />
            )}

            {!isLoading && analysis && analysis.kind === 'issue' && (
              <IssueView
                analysis={analysis}
                onReanalyze={() => void runContextAnalysis(buildContextFromAnalysis(analysis), true)}
                onOpenExternal={openExternal}
              />
            )}

            {!isLoading && analysis && analysis.kind === 'file' && (
              <FileView
                analysis={analysis}
                onReanalyze={() => void runContextAnalysis(buildContextFromAnalysis(analysis), true)}
                onOpenExternal={openExternal}
              />
            )}

            {!isLoading &&
              analysis &&
              (analysis.kind === undefined || analysis.kind === 'repo') && (
              <div className="space-y-3 pb-1">
                {/* Results Header & One-Liner Hero */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        openExternal(`https://github.com/${analysis.owner}/${analysis.repo}`)
                      }
                      className="geist-focus min-w-0 inline-flex items-center gap-1 font-mono text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors truncate cursor-pointer rounded"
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
                      <AgentExportMenu
                        input={{
                          kind: 'repo',
                          owner: analysis.owner,
                          repo: analysis.repo,
                          pageUrl:
                            analysis.pageUrl ||
                            `https://github.com/${analysis.owner}/${analysis.repo}`,
                          commitSha: analysis.commitSha || undefined,
                          result: analysis.result
                        }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runContextAnalysis(
                            createRepoContext(analysis.owner, analysis.repo),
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

                {analysis.result.repo_health && (
                  <RepoHealthCard health={analysis.result.repo_health} />
                )}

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
              kind={currentAnalysisKind}
              owner={analysis.owner}
              repo={analysis.repo}
              contextKey={currentAnalysisContextKey}
              sessionKey={`${currentAnalysisContextKey}:${analysis.analyzedAt}`}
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
          if (error?.code === 'MISSING_API_KEY' && updated.hasApiKey) {
            setError(null)
          }
        }}
        onOpenExternal={openExternal}
      />

      {viewerSvg && (
        <MermaidViewerOverlay
          svgMarkup={viewerSvg}
          onClose={handleCloseViewer}
          onPopout={
            isExtension &&
            analysis &&
            (analysis.kind === undefined || analysis.kind === 'repo') &&
            window.repoLens.openDiagramPopout
              ? () => {
                  const repoTitle = `${analysis.owner}/${analysis.repo}`
                  void window.repoLens.openDiagramPopout?.(
                    analysis.result.mermaid_diagram,
                    repoTitle
                  )
                }
              : undefined
          }
        />
      )}
    </div>
  )
}
