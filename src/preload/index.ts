import { contextBridge, ipcRenderer } from 'electron'
import type {
  AnalysisProgressEvent,
  AnalyzeRepoRequest,
  AppSettingsInput,
  AskRepoQuestionRequest,
  RepoPlainAPI,
  WindowStatePayload
} from '../shared/types'

const api: RepoPlainAPI = {
  analyzeRepo: (request: AnalyzeRepoRequest) => ipcRenderer.invoke('analyze-repo', request),
  onAnalysisProgress: (cb: (event: AnalysisProgressEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: AnalysisProgressEvent) => cb(data)
    ipcRenderer.on('analysis-progress', listener)
    return () => {
      ipcRenderer.removeListener('analysis-progress', listener)
    }
  },
  expandPanel: () => ipcRenderer.invoke('expand-panel'),
  collapsePanel: () => ipcRenderer.invoke('collapse-panel'),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('toggle-always-on-top'),
  getWindowState: () => ipcRenderer.invoke('get-window-state'),
  onWindowStateChanged: (cb: (state: WindowStatePayload) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: WindowStatePayload) => cb(state)
    ipcRenderer.on('window-state-changed', listener)
    return () => {
      ipcRenderer.removeListener('window-state-changed', listener)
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

contextBridge.exposeInMainWorld('repoPlain', api)
