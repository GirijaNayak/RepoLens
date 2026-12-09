import { Notification, app, globalShortcut, ipcMain, shell } from 'electron'
import { z } from 'zod'
import {
  AnalyzeRepoRequestSchema,
  AppSettingsSchema,
  AskRepoQuestionRequestSchema,
  CacheKeySchema,
  ExternalUrlSchema,
  PROVIDER_CONFIGS,
  type AnalysisProgressEvent,
  type AnalyzeRepoResponse,
  type AskRepoQuestionResponse
} from '../shared/types'
import { BrowserWatcher } from './browserWatcher'
import {
  analyzeRepoWithAI,
  askRepoQuestionWithAI,
  formatAIErrorMessage,
  saveRepoChatContext
} from './ai'
import {
  fetchRepoFiles,
  fetchRepoMetadataAndHead,
  parseGitHubUrl
} from './github'
import {
  clearAnalysisCache,
  deleteHistoryItem,
  getCachedAnalysis,
  getHasShownWelcome,
  getHistory,
  getSettings,
  getSettingsStatus,
  hasConfiguredApiAccess,
  loadCachedAnalysisByKey,
  saveCachedAnalysis,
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
    sendProgress({
      stage: 'metadata',
      message: `Checking ${repoRef.owner}/${repoRef.repo} on GitHub...`
    })
    const metaResult = await fetchRepoMetadataAndHead(repoRef)
    if (!metaResult.ok) {
      return metaResult.error
    }

    const { metadata } = metaResult

    if (!forceRefresh) {
      const cached = getCachedAnalysis(metadata.owner, metadata.repo, metadata.commitSha)
      if (cached) {
        saveRepoChatContext(cached.owner, cached.repo, '', cached.result)
        return {
          ok: true,
          owner: cached.owner,
          repo: cached.repo,
          defaultBranch: cached.defaultBranch,
          commitSha: cached.commitSha,
          cached: true,
          analysisMode: cached.analysisMode,
          result: cached.result,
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
      analysis
    )

    saveCachedAnalysis({
      owner: metadata.owner,
      repo: metadata.repo,
      defaultBranch: metadata.defaultBranch,
      commitSha: metadata.commitSha,
      analysisMode: filesResult.context.analysisMode,
      result: analysis,
      analyzedAt
    })

    return {
      ok: true,
      owner: metadata.owner,
      repo: metadata.repo,
      defaultBranch: metadata.defaultBranch,
      commitSha: metadata.commitSha,
      cached: false,
      analysisMode: filesResult.context.analysisMode,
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
      saveRepoChatContext(loaded.owner, loaded.repo, '', loaded.result)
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
