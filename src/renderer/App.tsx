import { useEffect, useState } from 'react'
import type { WindowStatePayload } from '../shared/types'
import { ExpandedPanel } from './components/ExpandedPanel'
import { FloatingPill } from './components/FloatingPill'

export default function App() {
  const [windowState, setWindowState] = useState<WindowStatePayload>({
    isExpanded: false,
    isPinned: true,
    activeRepo: null
  })
  const [openSettingsSignal, setOpenSettingsSignal] = useState(0)

  useEffect(() => {
    let mounted = true
    void window.repoLens.getWindowState().then((initial) => {
      if (mounted) {
        setWindowState(initial)
      }
    })

    const unsubState = window.repoLens.onWindowStateChanged((next) => {
      setWindowState(next)
    })

    const unsubActiveRepo = window.repoLens.onActiveRepoChanged((activeRepo) => {
      setWindowState((prev) => ({ ...prev, activeRepo }))
    })

    const unsubOpenSettings = window.repoLens.onOpenSettingsRequested(() => {
      setOpenSettingsSignal((n) => n + 1)
    })

    return () => {
      mounted = false
      unsubState()
      unsubActiveRepo()
      unsubOpenSettings()
    }
  }, [])

  const handleExpand = () => {
    void window.repoLens.expandPanel().then((next) => {
      setWindowState(next)
    })
  }

  const handleCollapse = () => {
    void window.repoLens.collapsePanel().then((next) => {
      setWindowState(next)
    })
  }

  const handleTogglePin = () => {
    void window.repoLens.togglePin().then((isPinned) => {
      setWindowState((prev) => ({ ...prev, isPinned }))
    })
  }

  if (!windowState.isExpanded) {
    return (
      <FloatingPill
        hasActiveRepo={Boolean(windowState.activeRepo)}
        onExpand={handleExpand}
      />
    )
  }

  return (
    <ExpandedPanel
      isPinned={windowState.isPinned}
      activeRepo={windowState.activeRepo}
      openSettingsSignal={openSettingsSignal}
      onCollapse={handleCollapse}
      onTogglePin={handleTogglePin}
    />
  )
}
