import { BrowserWindow, clipboard, screen } from 'electron'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import type { PillPosition, WindowStatePayload } from '../shared/types'
import { parseGitHubUrl } from './github'
import {
  getAlwaysOnTop,
  getPillPosition,
  setAlwaysOnTopSetting,
  setPillPosition
} from './store'

const currentDir = dirname(fileURLToPath(import.meta.url))

export const PILL_SIZE = 64
export const PANEL_WIDTH = 460
export const PANEL_HEIGHT = 680
const EDGE_MARGIN = 24
const CLAMP_PADDING = 8

let mainWindow: BrowserWindow | null = null
let isExpanded = false
let currentPillPos: PillPosition = { x: 0, y: 0 }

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

export async function getWindowStatePayload(): Promise<WindowStatePayload> {
  const alwaysOnTop = mainWindow ? mainWindow.isAlwaysOnTop() : getAlwaysOnTop()
  let clipboardRepo: WindowStatePayload['clipboardRepo'] = null
  if (isExpanded) {
    try {
      const clipText = await clipboard.readText()
      clipboardRepo = clipText ? parseGitHubUrl(clipText) : null
    } catch {
      clipboardRepo = null
    }
  }

  return {
    isExpanded,
    alwaysOnTop,
    clipboardRepo
  }
}

async function broadcastWindowState(): Promise<WindowStatePayload> {
  const payload = await getWindowStatePayload()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window-state-changed', payload)
  }
  return payload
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
  const alwaysOnTop = getAlwaysOnTop()

  mainWindow = new BrowserWindow({
    width: PILL_SIZE,
    height: PILL_SIZE,
    x: currentPillPos.x,
    y: currentPillPos.y,
    frame: false,
    transparent: true,
    alwaysOnTop,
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

  mainWindow.setAlwaysOnTop(alwaysOnTop, 'floating')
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
    mainWindow = null
  })

  return mainWindow
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export async function expandPanel(): Promise<WindowStatePayload> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return getWindowStatePayload()
  }

  if (!isExpanded) {
    // Anchor expanded panel inward toward the center of the display from pill position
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

  mainWindow.show()
  mainWindow.focus()
  return broadcastWindowState()
}

export async function collapsePanel(): Promise<WindowStatePayload> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return getWindowStatePayload()
  }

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

  return broadcastWindowState()
}

export async function togglePanel(): Promise<WindowStatePayload> {
  return isExpanded ? collapsePanel() : expandPanel()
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

export async function resetPillPosition(): Promise<WindowStatePayload> {
  const defaultPos = getDefaultPillPosition()
  currentPillPos = defaultPos
  setPillPosition(defaultPos)

  if (mainWindow && !mainWindow.isDestroyed()) {
    if (isExpanded) {
      isExpanded = false
    }
    applyBounds(defaultPos.x, defaultPos.y, PILL_SIZE, PILL_SIZE)
    mainWindow.show()
  }

  return broadcastWindowState()
}

export async function toggleAlwaysOnTop(): Promise<boolean> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return getAlwaysOnTop()
  }

  const next = !mainWindow.isAlwaysOnTop()
  mainWindow.setAlwaysOnTop(next, 'floating')
  setAlwaysOnTopSetting(next)
  await broadcastWindowState()
  return next
}
