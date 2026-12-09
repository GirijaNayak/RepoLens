import { contextBridge, ipcRenderer } from 'electron'
import type {
  AnalysisProgressEvent,
  AnalyzeContextRequest,
  AnalyzeRepoRequest,
  AppSettingsInput,
  AskRepoQuestionRequest,
  GitHubPageContext,
  RepoLensAPI,
  WindowStatePayload
} from '../shared/types'

const api: RepoLensAPI = {
  analyzeRepo: (request: AnalyzeRepoRequest) => ipcRenderer.invoke('analyze-repo', request),
  analyzeContext: (request: AnalyzeContextRequest) =>
    ipcRenderer.invoke('analyze-context', request),
  onAnalysisProgress: (cb: (event: AnalysisProgressEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: AnalysisProgressEvent) => cb(data)
    ipcRenderer.on('analysis-progress', listener)
    return () => {
      ipcRenderer.removeListener('analysis-progress', listener)
    }
  },
  expandPanel: () => ipcRenderer.invoke('expand-panel'),
  collapsePanel: () => ipcRenderer.invoke('collapse-panel'),
  setDiagramViewerOpen: (open: boolean) => ipcRenderer.invoke('set-diagram-viewer-open', open),
  togglePin: () => ipcRenderer.invoke('toggle-pin'),
  getWindowState: () => ipcRenderer.invoke('get-window-state'),
  onWindowStateChanged: (cb: (state: WindowStatePayload) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: WindowStatePayload) => cb(state)
    ipcRenderer.on('window-state-changed', listener)
    return () => {
      ipcRenderer.removeListener('window-state-changed', listener)
    }
  },
  onActiveRepoChanged: (cb: (context: GitHubPageContext | null) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, context: GitHubPageContext | null) =>
      cb(context)
    ipcRenderer.on('active-repo-changed', listener)
    return () => {
      ipcRenderer.removeListener('active-repo-changed', listener)
    }
  },
  onOpenSettingsRequested: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('open-settings-requested', listener)
    return () => {
      ipcRenderer.removeListener('open-settings-requested', listener)
    }
  },
  movePill: (dx: number, dy: number) => ipcRenderer.invoke('move-pill', { dx, dy }),
  savePillPosition: () => ipcRenderer.invoke('save-pill-position'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings: AppSettingsInput) => ipcRenderer.invoke('save-settings', settings),
  clearCache: () => ipcRenderer.invoke('clear-cache'),
  getHistory: () => ipcRenderer.invoke('get-history'),
  loadCachedAnalysis: (cacheKey: string) => ipcRenderer.invoke('load-cached-analysis', cacheKey),
  deleteHistoryItem: (cacheKey: string) => ipcRenderer.invoke('delete-history-item', cacheKey),
  askRepoQuestion: (request: AskRepoQuestionRequest) =>
    ipcRenderer.invoke('ask-repo-question', request),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url)
}

contextBridge.exposeInMainWorld('repoLens', api)
