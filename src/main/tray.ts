import { Menu, Tray, app, nativeImage } from 'electron'
import { clearAnalysisCache, getSettingsStatus } from './store'
import { openSettingsView, resetPillPosition, togglePanel } from './window'

let tray: Tray | null = null

function createTrayIcon() {
  const size = 32
  const buffer = Buffer.alloc(size * size * 4)
  const center = (size - 1) / 2
  const radius = size / 2 - 2

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const dx = x - center
      const dy = y - center
      const dist = Math.sqrt(dx * dx + dy * dy)

      if (dist <= radius) {
        // Gradient from indigo (#4f46e5) to cyan (#06b6d4) in BGRA order
        const t = (x + y) / (size * 2)
        const r = Math.round(79 * (1 - t) + 6 * t)
        const g = Math.round(70 * (1 - t) + 182 * t)
        const b = Math.round(229 * (1 - t) + 212 * t)

        const inLeftBar = x >= 10 && x <= 13 && y >= 11 && y <= 20
        const inRightBar = x >= 18 && x <= 21 && y >= 11 && y <= 20
        const inBridge = x >= 13 && x <= 18 && y >= 14 && y <= 17

        if (inLeftBar || inRightBar || inBridge) {
          buffer[idx] = 255 // B
          buffer[idx + 1] = 255 // G
          buffer[idx + 2] = 255 // R
          buffer[idx + 3] = 255 // A
        } else {
          buffer[idx] = b
          buffer[idx + 1] = g
          buffer[idx + 2] = r
          buffer[idx + 3] = 255
        }
      } else {
        buffer[idx] = 0
        buffer[idx + 1] = 0
        buffer[idx + 2] = 0
        buffer[idx + 3] = 0
      }
    }
  }

  return nativeImage.createFromBitmap(buffer, { width: size, height: size })
}

export function createTray(): Tray {
  if (tray) return tray

  const icon = createTrayIcon()
  tray = new Tray(icon)
  tray.setToolTip('RepoLens — GitHub Repo Assistant')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Settings',
      click: () => {
        openSettingsView()
      }
    },
    {
      label: 'Show / Hide RepoLens (Ctrl/Cmd+Shift+G)',
      click: () => {
        togglePanel()
      }
    },
    {
      label: 'Reset Pill Position',
      click: () => {
        resetPillPosition()
      }
    },
    {
      label: 'Clear Local Cache',
      click: () => {
        clearAnalysisCache()
      }
    },
    { type: 'separator' },
    {
      label: 'Quit RepoLens',
      click: () => {
        app.quit()
      }
    }
  ])

  tray.setContextMenu(contextMenu)
  tray.on('click', () => {
    if (!getSettingsStatus().hasGeminiApiKey) {
      openSettingsView()
    } else {
      togglePanel()
    }
  })

  return tray
}

export function destroyTray(): void {
  if (tray) {
    tray.destroy()
    tray = null
  }
}
