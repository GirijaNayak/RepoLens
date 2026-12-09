import { Notification, app, globalShortcut, ipcMain, shell } from 'electron'
import { z } from 'zod'
import {
  AnalyzeContextRequestSchema,
  AnalyzeRepoRequestSchema,
  AppSettingsSchema,
  AskRepoQuestionRequestSchema,
  CacheKeySchema,
  ExternalUrlSchema,
  PROVIDER_CONFIGS,
  type AnalysisProgressEvent,
  type AnalyzeContextResponse,
  type AnalyzeRepoResponse,
  type AppSettings,
  type AskRepoQuestionResponse,
  type FileAnalysisResult,
  type IssueAnalysisResult,
  type ParsedRepoRef,
  type PullRequestAnalysisResult,
  type RepoAnalysisResult
} from '../shared/types'
import { BrowserWatcher } from './browserWatcher'
import {
  analyzeFileWithAI,
  analyzeIssueWithAI,
  analyzePullRequestWithAI,
  analyzeRepoWithAI,
  askRepoQuestionWithAI,
  formatAIErrorMessage,
  saveRepoChatContext
} from './ai'
import {
  fetchFileContext,
  fetchIssueContext,
  fetchPullRequestContext,
  fetchRepoFiles,
  fetchRepoMetadataAndHead,
  parseGitHubUrl
} from './github'
import {
  buildFileCacheKey,
  buildIssueCacheKey,
  buildPrCacheKey,
  clearAnalysisCache,
  deleteHistoryItem,
  getCachedAnalysis,
  getCachedEntryByKey,
  getHasShownWelcome,
  getHistory,
  getSettings,
  getSettingsStatus,
  hasConfiguredApiAccess,
  loadCachedAnalysisByKey,
  saveCachedAnalysis,
  saveCachedEntry,
  saveSettings,
  setHasShownWelcome
} from './store'
import { createTray, destroyTray } from './tray'
import {
  collapsePanel,
  createMainWindow,
  expandPanel,
  getMainWindow,
  getWindowStatePayload,
  handleBrowserWatcherEvent,
  movePillBy,
  persistCurrentPillPosition,
  setAnalysisInProgress,
  setDiagramViewerOpen,
  togglePanel,
  togglePin
} from './window'

const MovePillSchema = z.object({
  dx: z.number().finite(),
  dy: z.number().finite()
})

const browserWatcher = new BrowserWatcher()

function sendProgress(event: AnalysisProgressEvent): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('analysis-progress', event)
  }
}

async function analyzeFullRepo(
  repoRef: ParsedRepoRef,
  forceRefresh: boolean,
  settings: AppSettings
): Promise<AnalyzeRepoResponse> {
  sendProgress({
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

  if (!forceRefresh) {
    const cached = getCachedAnalysis(metadata.owner, metadata.repo, metadata.commitSha)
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

  sendProgress({
    stage: 'files',
    message: 'Reading key project files and structure...'
  })
  const maxCodeChars = PROVIDER_CONFIGS[settings.aiProvider].maxCodeChars
  const filesResult = await fetchRepoFiles(metadata, { maxCodeChars })
  if (!filesResult.ok) {
    return filesResult.error
  }

  sendProgress({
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

  saveCachedAnalysis({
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

async function handleAnalyzeRepo(rawPayload: unknown): Promise<AnalyzeRepoResponse> {
  const parsedInput = AnalyzeRepoRequestSchema.safeParse(rawPayload)
  if (!parsedInput.success) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'No valid GitHub repository URL was provided.'
    }
  }

  const { url, forceRefresh } = parsedInput.data

  const settings = getSettings()
  if (!hasConfiguredApiAccess(settings)) {
    return {
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
    }
  }

  sendProgress({ stage: 'parsing', message: 'Checking repository link...' })
  const repoRef = parseGitHubUrl(url)
  if (!repoRef) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Invalid GitHub repository link.'
    }
  }

  setAnalysisInProgress(true)
  try {
    return await analyzeFullRepo(repoRef, forceRefresh, settings)
  } catch (err) {
    return {
      ok: false,
      code: 'LLM_ERROR',
      message: formatAIErrorMessage(err, settings.aiProvider)
    }
  } finally {
    setAnalysisInProgress(false)
  }
}

async function handleAnalyzeContext(rawPayload: unknown): Promise<AnalyzeContextResponse> {
  const parsedInput = AnalyzeContextRequestSchema.safeParse(rawPayload)
  if (!parsedInput.success) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Invalid GitHub page context provided.'
    }
  }

  const { context, forceRefresh } = parsedInput.data
  const settings = getSettings()
  if (!hasConfiguredApiAccess(settings)) {
    return {
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
    }
  }

  const maxChars = PROVIDER_CONFIGS[settings.aiProvider].maxCodeChars

  setAnalysisInProgress(true)
  try {
    if (context.kind === 'repo') {
      sendProgress({ stage: 'parsing', message: 'Preparing repository summary...' })
      return await analyzeFullRepo(
        {
          owner: context.owner,
          repo: context.repo,
          normalizedUrl: context.normalizedRepoUrl
        },
        forceRefresh,
        settings
      )
    }

    if (context.kind === 'pull_request') {
      const prNumber = context.prNumber
      if (!prNumber) {
        return { ok: false, code: 'INVALID_URL', message: 'Missing Pull Request number.' }
      }

      sendProgress({
        stage: 'metadata',
        message: `Fetching PR #${prNumber} details and diffs...`
      })
      const prFetch = await fetchPullRequestContext(context.owner, context.repo, prNumber, maxChars)
      if (!prFetch.ok) {
        return prFetch.error
      }

      const prCtx = prFetch.context
      const cacheKey = buildPrCacheKey(prCtx.owner, prCtx.repo, prCtx.prNumber, prCtx.updatedAt)

      if (!forceRefresh) {
        const cached = getCachedEntryByKey(cacheKey)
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

      sendProgress({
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

      saveCachedEntry(cacheKey, {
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

      sendProgress({
        stage: 'metadata',
        message: `Loading Issue #${issueNumber} thread...`
      })
      const issueFetch = await fetchIssueContext(context.owner, context.repo, issueNumber, maxChars)
      if (!issueFetch.ok) {
        return issueFetch.error
      }

      const issueCtx = issueFetch.context
      const cacheKey = buildIssueCacheKey(
        issueCtx.owner,
        issueCtx.repo,
        issueCtx.issueNumber,
        issueCtx.updatedAt
      )

      if (!forceRefresh) {
        const cached = getCachedEntryByKey(cacheKey)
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

      sendProgress({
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

      saveCachedEntry(cacheKey, {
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

    // context.kind === 'file'
    const rawBlobSegments =
      context.rawBlobSegments && context.rawBlobSegments.length >= 2
        ? context.rawBlobSegments
        : [context.ref || 'main', ...(context.filePath || '').split('/').filter(Boolean)]

    sendProgress({
      stage: 'files',
      message: `Fetching ${context.filePath || 'file'} directly...`
    })

    const fileFetch = await fetchFileContext(context.owner, context.repo, rawBlobSegments, maxChars)
    if (!fileFetch.ok) {
      return fileFetch.error
    }

    const fileCtx = fileFetch.context
    const cacheKey = buildFileCacheKey(
      fileCtx.owner,
      fileCtx.repo,
      fileCtx.resolvedRef,
      fileCtx.filePath
    )

    if (!forceRefresh) {
      const cached = getCachedEntryByKey(cacheKey)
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

    sendProgress({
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

    saveCachedEntry(cacheKey, {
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
  } finally {
    setAnalysisInProgress(false)
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('analyze-repo', async (_event, payload: unknown) => {
    return handleAnalyzeRepo(payload)
  })

  ipcMain.handle('analyze-context', async (_event, payload: unknown) => {
    return handleAnalyzeContext(payload)
  })

  ipcMain.handle('expand-panel', () => {
    return expandPanel()
  })

  ipcMain.handle('collapse-panel', () => {
    return collapsePanel()
  })

  ipcMain.handle('set-diagram-viewer-open', (_event, open: unknown) => {
    const parsed = z.boolean().safeParse(open)
    if (parsed.success) {
      setDiagramViewerOpen(parsed.data)
    }
  })

  ipcMain.handle('toggle-pin', () => {
    return togglePin()
  })

  ipcMain.handle('get-window-state', () => {
    return getWindowStatePayload()
  })

  ipcMain.handle('move-pill', (_event, payload: unknown) => {
    const parsed = MovePillSchema.safeParse(payload)
    if (parsed.success) {
      movePillBy(parsed.data.dx, parsed.data.dy)
    }
  })

  ipcMain.handle('save-pill-position', () => {
    persistCurrentPillPosition()
  })

  ipcMain.handle('get-settings', () => {
    return getSettingsStatus()
  })

  ipcMain.handle('save-settings', (_event, payload: unknown) => {
    const parsed = AppSettingsSchema.safeParse(payload)
    if (!parsed.success) {
      throw new Error('Invalid settings payload')
    }
    return saveSettings(parsed.data)
  })

  ipcMain.handle('clear-cache', () => {
    return clearAnalysisCache()
  })

  ipcMain.handle('get-history', () => {
    return getHistory()
  })

  ipcMain.handle('load-cached-analysis', (_event, rawCacheKey: unknown) => {
    const parsed = CacheKeySchema.safeParse(rawCacheKey)
    if (!parsed.success) {
      return null
    }
    const loaded = loadCachedAnalysisByKey(parsed.data)
    if (loaded) {
      saveRepoChatContext(loaded.owner, loaded.repo, '', loaded.result, loaded.contextKey)
    }
    return loaded
  })

  ipcMain.handle('delete-history-item', (_event, rawCacheKey: unknown) => {
    const parsed = CacheKeySchema.safeParse(rawCacheKey)
    if (!parsed.success) {
      return false
    }
    return deleteHistoryItem(parsed.data)
  })

  ipcMain.handle(
    'ask-repo-question',
    async (_event, rawPayload: unknown): Promise<AskRepoQuestionResponse> => {
      const parsed = AskRepoQuestionRequestSchema.safeParse(rawPayload)
      if (!parsed.success) {
        return {
          ok: false,
          message: 'Please enter a valid question.'
        }
      }

      const settings = getSettings()
      if (!hasConfiguredApiAccess(settings)) {
        return {
          ok: false,
          message: 'Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.'
        }
      }

      try {
        const answer = await askRepoQuestionWithAI(settings, parsed.data)
        return { ok: true, answer }
      } catch (err) {
        return {
          ok: false,
          message: formatAIErrorMessage(err, settings.aiProvider)
        }
      }
    }
  )

  ipcMain.handle('open-external', async (_event, rawUrl: unknown) => {
    const parsed = ExternalUrlSchema.safeParse(rawUrl)
    if (!parsed.success) {
      return false
    }
    await shell.openExternal(parsed.data)
    return true
  })
}

function showWelcomeNotificationIfFirstLaunch(): void {
  if (getHasShownWelcome()) return
  setHasShownWelcome(true)

  if (Notification.isSupported()) {
    const notification = new Notification({
      title: 'RepoLens is running',
      body: 'Open any public GitHub repository in your browser and the floating RepoLens button will appear.'
    })
    notification.show()
  }
}

const singleInstanceLock = app.requestSingleInstanceLock()

if (!singleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    expandPanel()
  })

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.repolens.app')
    }

    registerIpcHandlers()
    createMainWindow()
    createTray()

    globalShortcut.register('CommandOrControl+Shift+G', () => {
      togglePanel()
    })

    browserWatcher.on('change', (evt) => {
      handleBrowserWatcherEvent(evt)
    })
    browserWatcher.start()

    showWelcomeNotificationIfFirstLaunch()
  })

  app.on('before-quit', () => {
    browserWatcher.stop()
  })

  app.on('will-quit', () => {
    browserWatcher.stop()
    globalShortcut.unregisterAll()
    destroyTray()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
