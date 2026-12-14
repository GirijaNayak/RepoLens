import { extractGitHubContextFromUrl, type GitHubPageContext } from '../shared/types'
import { getActionBadgeForContext } from './helpers'

let lastEmittedContextKey: string | null | undefined = undefined

function configureSidePanelBehavior(): void {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
  }
}

async function updateActionBadge(
  tabId: number | undefined,
  context: GitHubPageContext | null
): Promise<void> {
  if (tabId === undefined) return
  const badge = getActionBadgeForContext(context)
  try {
    await chrome.action.setBadgeText({ tabId, text: badge.text })
    if (badge.backgroundColor) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.backgroundColor })
    }
    if (badge.textColor && chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ tabId, color: badge.textColor })
    }
  } catch {
    // Tab may have closed mid-update
  }
}

async function detectActiveTabContext(options?: {
  forceBroadcast?: boolean
}): Promise<GitHubPageContext | null> {
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    const rawUrl = activeTab?.url ?? ''
    const context = rawUrl ? extractGitHubContextFromUrl(rawUrl) : null

    await updateActionBadge(activeTab?.id, context)

    const nextKey = context?.contextKey ?? null
    if (options?.forceBroadcast || nextKey !== lastEmittedContextKey) {
      lastEmittedContextKey = nextKey
      chrome.runtime
        .sendMessage({
          type: 'REPOLENS_CONTEXT_CHANGED',
          context
        })
        .catch(() => {
          // Side panel closed; ignore "Receiving end does not exist"
        })
    }

    return context
  } catch {
    return null
  }
}

configureSidePanelBehavior()

chrome.runtime.onInstalled.addListener(() => {
  configureSidePanelBehavior()
  void detectActiveTabContext()
})

chrome.runtime.onStartup.addListener(() => {
  configureSidePanelBehavior()
  void detectActiveTabContext()
})

chrome.tabs.onActivated.addListener(() => {
  void detectActiveTabContext()
})

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!tab.active) return
  if (changeInfo.url || changeInfo.status === 'complete') {
    void detectActiveTabContext()
  }
})

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return
  void detectActiveTabContext()
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && typeof message === 'object' && message.type === 'REPOLENS_GET_ACTIVE_CONTEXT') {
    void detectActiveTabContext({ forceBroadcast: false }).then((context) => {
      sendResponse({ context })
    })
    return true
  }
  return false
})
