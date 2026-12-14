import {
  analyzeFileWithAI,
  analyzeIssueWithAI,
  analyzePullRequestWithAI,
  analyzeRepoWithAI,
  askRepoQuestionWithAI,
  formatAIErrorMessage,
  saveRepoChatContext
} from '../shared/ai'
import {
  fetchFileContext,
  fetchIssueContext,
  fetchPullRequestContext,
  fetchRepoFiles,
  fetchRepoMetadataAndHead,
  parseGitHubUrl
} from '../shared/github'
import {
  PROVIDER_CONFIGS,
  type AnalysisProgressEvent,
  type AnalyzeContextRequest,
  type AnalyzeContextResponse,
  type AnalyzeRepoRequest,
  type AnalyzeRepoResponse,
  type AppSettings,
  type AppSettingsInput,
  type AskRepoQuestionRequest,
  type AskRepoQuestionResponse,
  type FileAnalysisResult,
  type GitHubPageContext,
  type IssueAnalysisResult,
  type ParsedRepoRef,
  type PullRequestAnalysisResult,
  type RepoAnalysisResult,
  type RepoLensAPI,
  type WindowStatePayload
} from '../shared/types'
import { buildCustomOriginPattern, isSafeExternalUrl } from './helpers'
import {
  buildFileCacheKey,
  buildIssueCacheKey,
  buildPrCacheKey,
  buildRepoCacheKey,
  clearAnalysisCache,
  deleteHistoryItem,
  getCachedEntryByKey,
  getHistory,
  getSettings,
  getSettingsStatus,
  hasConfiguredApiAccess,
  loadCachedAnalysisByKey,
  saveCachedEntry,
  saveSettings
} from './storage'

export const DIAGRAM_VIEWER_SESSION_KEY = 'repolens_diagram_viewer'

const progressListeners = new Set<(event: AnalysisProgressEvent) => void>()

function emitProgress(event: AnalysisProgressEvent): void {
  for (const listener of progressListeners) {
    try {
      listener(event)
    } catch {
      // Ignore UI callback errors
    }
  }
}

async function queryActiveContextFromBackground(): Promise<GitHubPageContext | null> {
  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'REPOLENS_GET_ACTIVE_CONTEXT'
    })) as { context?: GitHubPageContext | null } | undefined
    return response?.context ?? null
  } catch {
    return null
  }
}

async function analyzeFullRepo(
  repoRef: ParsedRepoRef,
  forceRefresh: boolean,
  settings: AppSettings
): Promise<AnalyzeRepoResponse> {
  emitProgress({
    stage: 'metadata',
    message: `Checking ${repoRef.owner}/${repoRef.repo} on GitHub...`
  })
  const metaResult = await fetchRepoMetadataAndHead(repoRef)
  if (!metaResult.ok) {
    return metaResult.error
  }

  const { metadata } = metaResult
  const contextKey = `repo:${metadata.owner.toLowerCase()}/${metadata.repo.toLowerCase()}`
  const pageUrl = `https://github.com/${metadata.owner}/${metadata.repo}`
  const cacheKey = buildRepoCacheKey(metadata.owner, metadata.repo, metadata.commitSha)

  if (!forceRefresh) {
    const cached = await getCachedEntryByKey(cacheKey)
    if (cached) {
      const repoResult = cached.result as RepoAnalysisResult
      saveRepoChatContext(metadata.owner, metadata.repo, '', repoResult, contextKey)
      return {
        ok: true,
        kind: 'repo',
        owner: cached.owner,
        repo: cached.repo,
        defaultBranch: cached.defaultBranch || metadata.defaultBranch,
        commitSha: cached.commitSha || metadata.commitSha,
        pageUrl: cached.pageUrl || pageUrl,
        contextKey: cached.contextKey || contextKey,
        cached: true,
        analysisMode: cached.analysisMode || 'full',
        result: repoResult,
        analyzedAt: cached.analyzedAt
      }
    }
  }

  emitProgress({
    stage: 'files',
    message: 'Reading key project files and structure...'
  })
  const maxCodeChars = PROVIDER_CONFIGS[settings.aiProvider].maxCodeChars
  const filesResult = await fetchRepoFiles(metadata, { maxCodeChars })
  if (!filesResult.ok) {
    return filesResult.error
  }

  emitProgress({
    stage: 'synthesizing',
    message: 'Translating the codebase into plain English...'
  })

  const analysis = await analyzeRepoWithAI(settings, filesResult.context)
  const analyzedAt = Date.now()

  saveRepoChatContext(
    metadata.owner,
    metadata.repo,
    filesResult.context.directoryTreeSummary,
    analysis,
    contextKey
  )

  await saveCachedEntry(cacheKey, {
    kind: 'repo',
    label: `${metadata.owner}/${metadata.repo}`,
    owner: metadata.owner,
    repo: metadata.repo,
    defaultBranch: metadata.defaultBranch,
    commitSha: metadata.commitSha,
    pageUrl,
    contextKey,
    analysisMode: filesResult.context.analysisMode,
    result: analysis,
    analyzedAt
  })

  return {
    ok: true,
    kind: 'repo',
    owner: metadata.owner,
    repo: metadata.repo,
    defaultBranch: metadata.defaultBranch,
    commitSha: metadata.commitSha,
    pageUrl,
    contextKey,
    cached: false,
    analysisMode: filesResult.context.analysisMode,
    result: analysis,
    analyzedAt
  }
}

async function handleAnalyzeContext(request: AnalyzeContextRequest): Promise<AnalyzeContextResponse> {
  const settings = await getSettings()
  if (!hasConfiguredApiAccess(settings)) {
    return {
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
    }
  }

  const { context, forceRefresh } = request
  const maxChars = PROVIDER_CONFIGS[settings.aiProvider].maxCodeChars

  try {
    if (context.kind === 'repo') {
      emitProgress({ stage: 'parsing', message: 'Preparing repository summary...' })
      return await analyzeFullRepo(
        {
          owner: context.owner,
          repo: context.repo,
          normalizedUrl: context.normalizedRepoUrl
        },
        Boolean(forceRefresh),
        settings
      )
    }

    if (context.kind === 'pull_request') {
      const prNumber = context.prNumber
      if (!prNumber) {
        return { ok: false, code: 'INVALID_URL', message: 'Missing Pull Request number.' }
      }

      emitProgress({
        stage: 'metadata',
        message: `Fetching PR #${prNumber} details and diffs...`
      })
      const prFetch = await fetchPullRequestContext(context.owner, context.repo, prNumber, maxChars)
      if (!prFetch.ok) return prFetch.error

      const prCtx = prFetch.context
      const cacheKey = buildPrCacheKey(prCtx.owner, prCtx.repo, prCtx.prNumber, prCtx.updatedAt)

      if (!forceRefresh) {
        const cached = await getCachedEntryByKey(cacheKey)
        if (cached) {
          const cachedResult = cached.result as PullRequestAnalysisResult
          saveRepoChatContext(
            prCtx.owner,
            prCtx.repo,
            `PR #${prCtx.prNumber}: ${prCtx.title}\nFiles:\n${Array.from(prCtx.allChangedFilePaths).join('\n')}`,
            cachedResult,
            context.contextKey
          )
          return {
            ok: true,
            kind: 'pull_request',
            owner: prCtx.owner,
            repo: prCtx.repo,
            prNumber: prCtx.prNumber,
            pageUrl: prCtx.htmlUrl,
            contextKey: context.contextKey,
            cached: true,
            isLargePr: Boolean(cached.isLargePr),
            result: cachedResult,
            analyzedAt: cached.analyzedAt
          }
        }
      }

      emitProgress({
        stage: 'synthesizing',
        message: `Explaining PR #${prNumber} in plain English...`
      })
      const analysis = await analyzePullRequestWithAI(settings, prCtx)
      const analyzedAt = Date.now()

      saveRepoChatContext(
        prCtx.owner,
        prCtx.repo,
        `PR #${prCtx.prNumber}: ${prCtx.title}\n${prCtx.body}\nChanged files:\n${Array.from(prCtx.allChangedFilePaths).join('\n')}`,
        analysis,
        context.contextKey
      )

      await saveCachedEntry(cacheKey, {
        kind: 'pull_request',
        label: `${prCtx.owner}/${prCtx.repo} #${prCtx.prNumber}`,
        owner: prCtx.owner,
        repo: prCtx.repo,
        prNumber: prCtx.prNumber,
        isLargePr: prCtx.isLargePr,
        pageUrl: prCtx.htmlUrl,
        contextKey: context.contextKey,
        result: analysis,
        analyzedAt
      })

      return {
        ok: true,
        kind: 'pull_request',
        owner: prCtx.owner,
        repo: prCtx.repo,
        prNumber: prCtx.prNumber,
        pageUrl: prCtx.htmlUrl,
        contextKey: context.contextKey,
        cached: false,
        isLargePr: prCtx.isLargePr,
        result: analysis,
        analyzedAt
      }
    }

    if (context.kind === 'issue') {
      const issueNumber = context.issueNumber
      if (!issueNumber) {
        return { ok: false, code: 'INVALID_URL', message: 'Missing Issue number.' }
      }

      emitProgress({
        stage: 'metadata',
        message: `Loading Issue #${issueNumber} thread...`
      })
      const issueFetch = await fetchIssueContext(context.owner, context.repo, issueNumber, maxChars)
      if (!issueFetch.ok) return issueFetch.error

      const issueCtx = issueFetch.context
      const cacheKey = buildIssueCacheKey(
        issueCtx.owner,
        issueCtx.repo,
        issueCtx.issueNumber,
        issueCtx.updatedAt
      )

      if (!forceRefresh) {
        const cached = await getCachedEntryByKey(cacheKey)
        if (cached) {
          const cachedResult = cached.result as IssueAnalysisResult
          saveRepoChatContext(
            issueCtx.owner,
            issueCtx.repo,
            issueCtx.formattedThread.slice(0, 8_000),
            cachedResult,
            context.contextKey
          )
          return {
            ok: true,
            kind: 'issue',
            owner: issueCtx.owner,
            repo: issueCtx.repo,
            issueNumber: issueCtx.issueNumber,
            pageUrl: issueCtx.htmlUrl,
            contextKey: context.contextKey,
            cached: true,
            result: cachedResult,
            analyzedAt: cached.analyzedAt
          }
        }
      }

      emitProgress({
        stage: 'synthesizing',
        message: `Summarizing Issue #${issueNumber} discussion...`
      })
      const analysis = await analyzeIssueWithAI(settings, issueCtx)
      const analyzedAt = Date.now()

      saveRepoChatContext(
        issueCtx.owner,
        issueCtx.repo,
        issueCtx.formattedThread.slice(0, 8_000),
        analysis,
        context.contextKey
      )

      await saveCachedEntry(cacheKey, {
        kind: 'issue',
        label: `${issueCtx.owner}/${issueCtx.repo} #${issueCtx.issueNumber}`,
        owner: issueCtx.owner,
        repo: issueCtx.repo,
        issueNumber: issueCtx.issueNumber,
        pageUrl: issueCtx.htmlUrl,
        contextKey: context.contextKey,
        result: analysis,
        analyzedAt
      })

      return {
        ok: true,
        kind: 'issue',
        owner: issueCtx.owner,
        repo: issueCtx.repo,
        issueNumber: issueCtx.issueNumber,
        pageUrl: issueCtx.htmlUrl,
        contextKey: context.contextKey,
        cached: false,
        result: analysis,
        analyzedAt
      }
    }

    const rawBlobSegments =
      context.rawBlobSegments && context.rawBlobSegments.length >= 2
        ? context.rawBlobSegments
        : [context.ref || 'main', ...(context.filePath || '').split('/').filter(Boolean)]

    emitProgress({
      stage: 'files',
      message: `Fetching ${context.filePath || 'file'} directly...`
    })

    const fileFetch = await fetchFileContext(context.owner, context.repo, rawBlobSegments, maxChars)
    if (!fileFetch.ok) return fileFetch.error

    const fileCtx = fileFetch.context
    const cacheKey = buildFileCacheKey(
      fileCtx.owner,
      fileCtx.repo,
      fileCtx.resolvedRef,
      fileCtx.filePath
    )

    if (!forceRefresh) {
      const cached = await getCachedEntryByKey(cacheKey)
      if (cached) {
        const cachedResult = cached.result as FileAnalysisResult
        saveRepoChatContext(
          fileCtx.owner,
          fileCtx.repo,
          `File: ${fileCtx.filePath} (${fileCtx.resolvedRef})\n${fileCtx.content.slice(0, 8_000)}`,
          cachedResult,
          context.contextKey
        )
        return {
          ok: true,
          kind: 'file',
          owner: fileCtx.owner,
          repo: fileCtx.repo,
          ref: fileCtx.resolvedRef,
          filePath: fileCtx.filePath,
          pageUrl: fileCtx.pageUrl,
          contextKey: context.contextKey,
          cached: true,
          result: cachedResult,
          analyzedAt: cached.analyzedAt
        }
      }
    }

    emitProgress({
      stage: 'synthesizing',
      message: `Explaining ${fileCtx.fileName} in plain English...`
    })
    const analysis = await analyzeFileWithAI(settings, fileCtx)
    const analyzedAt = Date.now()

    saveRepoChatContext(
      fileCtx.owner,
      fileCtx.repo,
      `File: ${fileCtx.filePath} (${fileCtx.resolvedRef})\n${fileCtx.content.slice(0, 8_000)}`,
      analysis,
      context.contextKey
    )

    await saveCachedEntry(cacheKey, {
      kind: 'file',
      label: fileCtx.filePath,
      owner: fileCtx.owner,
      repo: fileCtx.repo,
      ref: fileCtx.resolvedRef,
      filePath: fileCtx.filePath,
      pageUrl: fileCtx.pageUrl,
      contextKey: context.contextKey,
      result: analysis,
      analyzedAt
    })

    return {
      ok: true,
      kind: 'file',
      owner: fileCtx.owner,
      repo: fileCtx.repo,
      ref: fileCtx.resolvedRef,
      filePath: fileCtx.filePath,
      pageUrl: fileCtx.pageUrl,
      contextKey: context.contextKey,
      cached: false,
      result: analysis,
      analyzedAt
    }
  } catch (err) {
    return {
      ok: false,
      code: 'LLM_ERROR',
      message: formatAIErrorMessage(err, settings.aiProvider)
    }
  }
}

export async function openDiagramPopout(mermaidCode: string, title?: string): Promise<void> {
  if (chrome.storage?.session) {
    await chrome.storage.session.set({
      [DIAGRAM_VIEWER_SESSION_KEY]: { mermaidCode, title }
    })
  }
  await chrome.windows.create({
    url: chrome.runtime.getURL('viewer.html'),
    type: 'popup',
    width: 640,
    height: 680
  })
}

export function installExtensionBridge(): void {
  window.__REPOLENS_RUNTIME__ = 'extension'

  const api: RepoLensAPI = {
    analyzeRepo: async (request: AnalyzeRepoRequest): Promise<AnalyzeRepoResponse> => {
      const settings = await getSettings()
      if (!hasConfiguredApiAccess(settings)) {
        return {
          ok: false,
          code: 'MISSING_API_KEY',
          message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
        }
      }
      emitProgress({ stage: 'parsing', message: 'Checking repository link...' })
      const repoRef = parseGitHubUrl(request.url)
      if (!repoRef) {
        return {
          ok: false,
          code: 'INVALID_URL',
          message: 'Invalid GitHub repository link.'
        }
      }
      try {
        return await analyzeFullRepo(repoRef, Boolean(request.forceRefresh), settings)
      } catch (err) {
        return {
          ok: false,
          code: 'LLM_ERROR',
          message: formatAIErrorMessage(err, settings.aiProvider)
        }
      }
    },

    analyzeContext: handleAnalyzeContext,

    onAnalysisProgress: (cb: (event: AnalysisProgressEvent) => void) => {
      progressListeners.add(cb)
      return () => {
        progressListeners.delete(cb)
      }
    },

    expandPanel: async (): Promise<WindowStatePayload> => ({
      isExpanded: true,
      isPinned: true,
      activeContext: await queryActiveContextFromBackground()
    }),

    collapsePanel: async (): Promise<WindowStatePayload> => ({
      isExpanded: true,
      isPinned: true,
      activeContext: await queryActiveContextFromBackground()
    }),

    setDiagramViewerOpen: async () => {
      // Handled inside the Side Panel overlay in extension mode
    },

    togglePin: async () => true,

    getWindowState: async (): Promise<WindowStatePayload> => ({
      isExpanded: true,
      isPinned: true,
      activeContext: await queryActiveContextFromBackground()
    }),

    onWindowStateChanged: () => {
      return () => {}
    },

    onActiveRepoChanged: (cb: (context: GitHubPageContext | null) => void) => {
      const listener = (message: unknown) => {
        if (
          message &&
          typeof message === 'object' &&
          (message as { type?: string }).type === 'REPOLENS_CONTEXT_CHANGED'
        ) {
          cb((message as { context?: GitHubPageContext | null }).context ?? null)
        }
      }
      chrome.runtime.onMessage.addListener(listener)
      void queryActiveContextFromBackground().then((ctx) => cb(ctx))
      return () => {
        chrome.runtime.onMessage.removeListener(listener)
      }
    },

    onOpenSettingsRequested: () => {
      return () => {}
    },

    movePill: async () => {},
    savePillPosition: async () => {},

    getSettings: getSettingsStatus,

    saveSettings: async (input: AppSettingsInput) => {
      const provider = input.aiProvider ?? 'gemini'
      if (provider === 'custom') {
        const rawUrl = input.aiCustomBaseUrl?.trim() ?? ''
        const originPattern = buildCustomOriginPattern(rawUrl)
        if (!originPattern) {
          throw new Error('Enter a valid http:// or https:// Custom Base URL.')
        }
        if (chrome.permissions?.request) {
          const granted = await chrome.permissions.request({ origins: [originPattern] })
          if (!granted) {
            throw new Error(
              `Permission denied for ${originPattern}. Approve browser access to connect to your custom endpoint.`
            )
          }
        }
      }
      return saveSettings(input)
    },

    clearCache: clearAnalysisCache,
    getHistory,

    loadCachedAnalysis: async (cacheKey: string) => {
      const loaded = await loadCachedAnalysisByKey(cacheKey)
      if (loaded) {
        saveRepoChatContext(loaded.owner, loaded.repo, '', loaded.result, loaded.contextKey)
      }
      return loaded
    },

    deleteHistoryItem,

    askRepoQuestion: async (request: AskRepoQuestionRequest): Promise<AskRepoQuestionResponse> => {
      const settings = await getSettings()
      if (!hasConfiguredApiAccess(settings)) {
        return {
          ok: false,
          message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
        }
      }
      try {
        const answer = await askRepoQuestionWithAI(settings, {
          owner: request.owner,
          repo: request.repo,
          contextKey: request.contextKey,
          question: request.question,
          history: request.history ?? []
        })
        return { ok: true, answer }
      } catch (err) {
        return {
          ok: false,
          message: formatAIErrorMessage(err, settings.aiProvider)
        }
      }
    },

    openExternal: async (url: string) => {
      if (!isSafeExternalUrl(url)) {
        return false
      }
      await chrome.tabs.create({ url: url.trim() })
      return true
    },

    openDiagramPopout
  }

  window.repoLens = api
}
