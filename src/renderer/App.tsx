import { useEffect, useState } from 'react'
import type { WindowStatePayload } from '../shared/types'
import { ExpandedPanel } from './components/ExpandedPanel'
import { FloatingPill } from './components/FloatingPill'

export default function App() {
  const [windowState, setWindowState] = useState<WindowStatePayload>({
    isExpanded: false,
    alwaysOnTop: true,
    clipboardRepo: null
  })

  useEffect(() => {
    let mounted = true
    void window.repoPlain.getWindowState().then((initial) => {
      if (mounted) {
        setWindowState(initial)
      }
    })

    const unsubscribe = window.repoPlain.onWindowStateChanged((next) => {
      setWindowState(next)
    })

    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  const handleExpand = () => {
    void window.repoPlain.expandPanel().then((next) => {
      setWindowState(next)
    })
  }

  const handleCollapse = () => {
    void window.repoPlain.collapsePanel().then((next) => {
      setWindowState(next)
    })
  }

  const handleToggleAlwaysOnTop = () => {
    void window.repoPlain.toggleAlwaysOnTop().then((alwaysOnTop) => {
      setWindowState((prev) => ({ ...prev, alwaysOnTop }))
    })
  }

  if (!windowState.isExpanded) {
    return <FloatingPill onExpand={handleExpand} />
  }

  return (
    <ExpandedPanel
      alwaysOnTop={windowState.alwaysOnTop}
      clipboardRepo={windowState.clipboardRepo}
      onCollapse={handleCollapse}
      onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
    />
  )
}
