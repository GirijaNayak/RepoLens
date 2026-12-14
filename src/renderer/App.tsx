import { useEffect, useState } from 'react'
import type { WindowStatePayload } from '../shared/types'
import { ExpandedPanel } from './components/ExpandedPanel'
import { FloatingPill } from './components/FloatingPill'
import { isExtensionRuntime } from './lib/runtime'

export default function App() {
  const isExtension = isExtensionRuntime()
  const [windowState, setWindowState] = useState<WindowStatePayload>({
    isExpanded: isExtension,
    isPinned: true,
    activeContext: null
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

    const unsubActiveRepo = window.repoLens.onActiveRepoChanged((activeContext) => {
      setWindowState((prev) => ({ ...prev, activeContext }))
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

  if (!isExtension && !windowState.isExpanded) {
    return (
      <FloatingPill
        hasActiveRepo={Boolean(windowState.activeContext)}
        onExpand={handleExpand}
      />
    )
  }

  return (
    <ExpandedPanel
      isPinned={windowState.isPinned}
      activeContext={windowState.activeContext}
      openSettingsSignal={openSettingsSignal}
      onCollapse={handleCollapse}
      onTogglePin={handleTogglePin}
    />
  )
}
