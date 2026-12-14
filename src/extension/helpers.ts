import type { CachedAnalysisEntry, GitHubPageContext } from '../shared/types'

export const MAX_EXTENSION_CACHE_ENTRIES = 40

export interface ActionBadgeSpec {
  text: string
  backgroundColor?: string
  textColor?: string
}

export function getActionBadgeForContext(context: GitHubPageContext | null): ActionBadgeSpec {
  if (!context) {
    return { text: '' }
  }
  if (context.kind === 'repo') {
    return { text: 'REPO', backgroundColor: '#18181B', textColor: '#EDEDED' }
  }
  if (context.kind === 'pull_request') {
    return { text: 'PR', backgroundColor: '#0070F3', textColor: '#FFFFFF' }
  }
  if (context.kind === 'issue') {
    return { text: 'ISS', backgroundColor: '#F5A623', textColor: '#000000' }
  }
  return { text: 'FILE', backgroundColor: '#22C55E', textColor: '#000000' }
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function buildCustomOriginPattern(rawBaseUrl: string): string | null {
  const trimmed = rawBaseUrl.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
    return `${parsed.origin}/*`
  } catch {
    return null
  }
}

export function pruneCacheEntries(
  cache: Record<string, CachedAnalysisEntry>,
  maxEntries = MAX_EXTENSION_CACHE_ENTRIES
): Record<string, CachedAnalysisEntry> {
  const keys = Object.keys(cache)
  if (keys.length <= maxEntries) {
    return { ...cache }
  }

  const sorted = [...keys].sort(
    (a, b) => (cache[b]?.analyzedAt ?? 0) - (cache[a]?.analyzedAt ?? 0)
  )
  const kept = sorted.slice(0, maxEntries)
  const next: Record<string, CachedAnalysisEntry> = {}
  for (const key of kept) {
    next[key] = cache[key]
  }
  return next
}
