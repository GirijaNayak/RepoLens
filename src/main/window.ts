import { BrowserWindow, screen } from 'electron'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import type { ParsedRepoRef, PillPosition, WindowStatePayload } from '../shared/types'
import type { BrowserWatcherEvent } from './browserWatcher'
import {
  getIsPinned,
  getPillPosition,
  getSettingsStatus,
  setIsPinnedSetting,
  setPillPosition
} from './store'

const currentDir = dirname(fileURLToPath(import.meta.url))

export const PILL_SIZE = 56
export const PANEL_WIDTH = 360
export const PANEL_HEIGHT = 520
export const DIAGRAM_VIEWER_WIDTH = 560
export const DIAGRAM_VIEWER_HEIGHT = 640
const EDGE_MARGIN = 24
const CLAMP_PADDING = 8
const PILL_HIDE_DEBOUNCE_MS = 500
const UNPINNED_HIDE_DEBOUNCE_MS = 150

let mainWindow: BrowserWindow | null = null
let isExpanded = false
let isDiagramViewerOpen = false
let savedPanelBounds: PillPosition | null = null
let isPinned = true
let isOnGitHubRepo = false
let isAnalysisInProgress = false
let activeDetectedRepo: ParsedRepoRef | null = null
let hideTimer: NodeJS.Timeout | null = null
let currentPillPos: PillPosition = { x: 0, y: 0 }

function clearHideTimer(): void {
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
}

function ensureFloatingOnTop(win: BrowserWindow): void {
  if (!win.isDestroyed()) {
    win.setAlwaysOnTop(true, 'floating')
  }
}

function scheduleHideIfAppropriate(): void {
  clearHideTimer()
  if (isOnGitHubRepo) {
    return
  }

  if (isPinned) {
    // When pinned: expanded panel stays visible across all tabs/apps;
    // collapsed pill still auto-hides after 500ms (unless mid-analysis).
    if (isExpanded || isAnalysisInProgress) {
      return
    }
    hideTimer = setTimeout(() => {
      hideTimer = null
      if (
        isPinned &&
        !isExpanded &&
        !isAnalysisInProgress &&
        !isOnGitHubRepo &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        mainWindow.hide()
      }
    }, PILL_HIDE_DEBOUNCE_MS)
    return
  }

  // When unpinned: hide after 150ms even if expanded or analyzing
  // without resetting state, scroll position, or cancelling background work.
  hideTimer = setTimeout(() => {
    hideTimer = null
    if (!isPinned && !isOnGitHubRepo && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide()
    }
  }, UNPINNED_HIDE_DEBOUNCE_MS)
}

function clampToWorkArea(
  x: number,
  y: number,
  width: number,
  height: number,
  padding = 0
): PillPosition {
  const centerPoint = {
    x: Math.round(x + width / 2),
    y: Math.round(y + height / 2)
  }
  const { workArea } = screen.getDisplayNearestPoint(centerPoint)

  const minX = workArea.x + padding
  const maxX = Math.max(minX, workArea.x + workArea.width - width - padding)
  const minY = workArea.y + padding
  const maxY = Math.max(minY, workArea.y + workArea.height - height - padding)

  return {
    x: Math.round(Math.max(minX, Math.min(x, maxX))),
    y: Math.round(Math.max(minY, Math.min(y, maxY)))
  }
}

export function getDefaultPillPosition(): PillPosition {
  const { workArea } = screen.getPrimaryDisplay()
  return clampToWorkArea(
    workArea.x + workArea.width - PILL_SIZE - EDGE_MARGIN,
    workArea.y + workArea.height - PILL_SIZE - EDGE_MARGIN,
    PILL_SIZE,
    PILL_SIZE
  )
}

function getInitialPillPosition(): PillPosition {
  const saved = getPillPosition()
  if (saved) {
    return clampToWorkArea(saved.x, saved.y, PILL_SIZE, PILL_SIZE)
  }
  return getDefaultPillPosition()
}

export function getWindowStatePayload(): WindowStatePayload {
  return {
    isExpanded,
    isPinned,
    activeRepo: activeDetectedRepo
  }
}

function broadcastWindowState(): WindowStatePayload {
  const payload = getWindowStatePayload()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window-state-changed', payload)
  }
  return payload
}

function broadcastActiveRepo(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('active-repo-changed', activeDetectedRepo)
  }
}

function applyBounds(x: number, y: number, width: number, height: number): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.setResizable(true)
  mainWindow.setMinimumSize(width, height)
  mainWindow.setBounds({ x: Math.round(x), y: Math.round(y), width, height })
  mainWindow.setResizable(false)
}

export function createMainWindow(): BrowserWindow {
  currentPillPos = getInitialPillPosition()
  isPinned = getIsPinned()

  mainWindow = new BrowserWindow({
    width: PILL_SIZE,
    height: PILL_SIZE,
    x: currentPillPos.x,
    y: currentPillPos.y,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(currentDir, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  ensureFloatingOnTop(mainWindow)
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  // Never allow navigating the floating window away from the app
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && targetUrl.startsWith(devUrl)) {
      return
    }
    if (targetUrl.startsWith('file://')) {
      return
    }
    event.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(currentDir, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    clearHideTimer()
    mainWindow = null
  })

  return mainWindow
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export function setAnalysisInProgress(inProgress: boolean): void {
  isAnalysisInProgress = inProgress
  if (!inProgress && isPinned && !isExpanded && !isOnGitHubRepo) {
    scheduleHideIfAppropriate()
  }
}

export function handleBrowserWatcherEvent(event: BrowserWatcherEvent): void {
  if (event.type === 'self_focus') {
    clearHideTimer()
    if (mainWindow && !mainWindow.isDestroyed()) {
      ensureFloatingOnTop(mainWindow)
    }
    return
  }

  if (event.type === 'github_repo') {
    clearHideTimer()
    isOnGitHubRepo = true
    activeDetectedRepo = {
      owner: event.owner,
      repo: event.repo,
      normalizedUrl: event.url
    }
    broadcastActiveRepo()
    broadcastWindowState()

    if (mainWindow && !mainWindow.isDestroyed()) {
      ensureFloatingOnTop(mainWindow)
      if (!mainWindow.isVisible()) {
        mainWindow.showInactive()
      }
      mainWindow.moveTop()
    }
    return
  }

  // event.type === 'non_github'
  isOnGitHubRepo = false
  scheduleHideIfAppropriate()
}

export function expandPanel(forceOpenSettings = false): WindowStatePayload {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return getWindowStatePayload()
  }

  clearHideTimer()

  if (!isExpanded) {
    const pillCenter = {
      x: currentPillPos.x + PILL_SIZE / 2,
      y: currentPillPos.y + PILL_SIZE / 2
    }
    const { workArea } = screen.getDisplayNearestPoint(pillCenter)

    const isRightHalf = pillCenter.x > workArea.x + workArea.width / 2
    const isBottomHalf = pillCenter.y > workArea.y + workArea.height / 2

    const desiredX = isRightHalf
      ? currentPillPos.x + PILL_SIZE - PANEL_WIDTH
      : currentPillPos.x
    const desiredY = isBottomHalf
      ? currentPillPos.y + PILL_SIZE - PANEL_HEIGHT
      : currentPillPos.y

    const clamped = clampToWorkArea(
      desiredX,
      desiredY,
      PANEL_WIDTH,
      PANEL_HEIGHT,
      CLAMP_PADDING
    )

    isExpanded = true
    applyBounds(clamped.x, clamped.y, PANEL_WIDTH, PANEL_HEIGHT)
  }

  ensureFloatingOnTop(mainWindow)
  mainWindow.show()
  mainWindow.focus()

  broadcastActiveRepo()
  const payload = broadcastWindowState()
  if (forceOpenSettings || !getSettingsStatus().hasGeminiApiKey) {
    mainWindow.webContents.send('open-settings-requested')
  }
  return payload
}

export function openSettingsView(): WindowStatePayload {
  return expandPanel(true)
}

export function collapsePanel(): WindowStatePayload {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return getWindowStatePayload()
  }

  isDiagramViewerOpen = false
  savedPanelBounds = null

  if (isExpanded) {
    const clampedPill = clampToWorkArea(
      currentPillPos.x,
      currentPillPos.y,
      PILL_SIZE,
      PILL_SIZE
    )
    currentPillPos = clampedPill
    isExpanded = false
    applyBounds(clampedPill.x, clampedPill.y, PILL_SIZE, PILL_SIZE)
  }

  ensureFloatingOnTop(mainWindow)
  scheduleHideIfAppropriate()
  return broadcastWindowState()
}

export function setDiagramViewerOpen(open: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed() || !isExpanded) {
    isDiagramViewerOpen = false
    savedPanelBounds = null
    return
  }

  clearHideTimer()

  if (open) {
    if (isDiagramViewerOpen) return

    const current = mainWindow.getBounds()
    savedPanelBounds = { x: current.x, y: current.y }

    const centerPoint = {
      x: current.x + current.width / 2,
      y: current.y + current.height / 2
    }
    const { workArea } = screen.getDisplayNearestPoint(centerPoint)

    const isRightHalf = centerPoint.x > workArea.x + workArea.width / 2
    const isBottomHalf = centerPoint.y > workArea.y + workArea.height / 2

    const desiredX = isRightHalf
      ? current.x + current.width - DIAGRAM_VIEWER_WIDTH
      : current.x
    const desiredY = isBottomHalf
      ? current.y + current.height - DIAGRAM_VIEWER_HEIGHT
      : current.y

    const clamped = clampToWorkArea(
      desiredX,
      desiredY,
      DIAGRAM_VIEWER_WIDTH,
      DIAGRAM_VIEWER_HEIGHT,
      CLAMP_PADDING
    )

    isDiagramViewerOpen = true
    applyBounds(clamped.x, clamped.y, DIAGRAM_VIEWER_WIDTH, DIAGRAM_VIEWER_HEIGHT)
    ensureFloatingOnTop(mainWindow)
    return
  }

  if (!isDiagramViewerOpen) return

  isDiagramViewerOpen = false
  const fallback = mainWindow.getBounds()
  const targetPos = savedPanelBounds ?? { x: fallback.x, y: fallback.y }
  savedPanelBounds = null

  const clamped = clampToWorkArea(
    targetPos.x,
    targetPos.y,
    PANEL_WIDTH,
    PANEL_HEIGHT,
    CLAMP_PADDING
  )
  applyBounds(clamped.x, clamped.y, PANEL_WIDTH, PANEL_HEIGHT)
  ensureFloatingOnTop(mainWindow)
}

export function togglePanel(): WindowStatePayload {
  if (isExpanded) {
    return collapsePanel()
  }
  return expandPanel(!getSettingsStatus().hasGeminiApiKey)
}

export function movePillBy(dx: number, dy: number): void {
  if (!mainWindow || mainWindow.isDestroyed() || isExpanded) return

  const next = clampToWorkArea(
    currentPillPos.x + dx,
    currentPillPos.y + dy,
    PILL_SIZE,
    PILL_SIZE
  )
  currentPillPos = next
  applyBounds(next.x, next.y, PILL_SIZE, PILL_SIZE)
}

export function persistCurrentPillPosition(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const clamped = clampToWorkArea(
    currentPillPos.x,
    currentPillPos.y,
    PILL_SIZE,
    PILL_SIZE
  )
  currentPillPos = clamped
  setPillPosition(clamped)
}

export function resetPillPosition(): WindowStatePayload {
  const defaultPos = getDefaultPillPosition()
  currentPillPos = defaultPos
  setPillPosition(defaultPos)

  if (mainWindow && !mainWindow.isDestroyed()) {
    clearHideTimer()
    isDiagramViewerOpen = false
    savedPanelBounds = null
    if (isExpanded) {
      isExpanded = false
    }
    applyBounds(defaultPos.x, defaultPos.y, PILL_SIZE, PILL_SIZE)
    ensureFloatingOnTop(mainWindow)
    if (isOnGitHubRepo) {
      mainWindow.showInactive()
      mainWindow.moveTop()
    } else {
      mainWindow.hide()
    }
  }

  return broadcastWindowState()
}

export function togglePin(): boolean {
  isPinned = !isPinned
  setIsPinnedSetting(isPinned)

  if (mainWindow && !mainWindow.isDestroyed()) {
    ensureFloatingOnTop(mainWindow)
  }

  broadcastWindowState()
  return isPinned
}
