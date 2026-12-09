import Store from 'electron-store'
import {
  DEFAULT_GEMINI_MODEL,
  type AnalyzeRepoSuccess,
  type AppSettings,
  type CachedAnalysisEntry,
  type HistoryItem,
  type PillPosition,
  type SettingsStatus
} from '../shared/types'

interface StoreSchema {
  settings: AppSettings
  pillPosition: PillPosition | null
  isPinned: boolean
  alwaysOnTop?: boolean
  hasShownWelcome: boolean
  cache: Record<string, CachedAnalysisEntry>
}

const MAX_CACHE_ENTRIES = 50

const store = new Store<StoreSchema>({
  name: 'repolens-data',
  defaults: {
    settings: {
      geminiApiKey: '',
      geminiModel: DEFAULT_GEMINI_MODEL
    },
    pillPosition: null,
    isPinned: true,
    hasShownWelcome: false,
    cache: {}
  }
})

export function getSettings(): AppSettings {
  const saved = store.get('settings')
  return {
    geminiApiKey: saved?.geminiApiKey ?? '',
    geminiModel: saved?.geminiModel?.trim() || DEFAULT_GEMINI_MODEL
  }
}

export function getSettingsStatus(): SettingsStatus {
  const settings = getSettings()
  return {
    geminiApiKey: settings.geminiApiKey,
    geminiModel: settings.geminiModel,
    hasGeminiApiKey: settings.geminiApiKey.trim().length > 0
  }
}

export function saveSettings(next: AppSettings): SettingsStatus {
  store.set('settings', {
    geminiApiKey: next.geminiApiKey.trim(),
    geminiModel: next.geminiModel?.trim() || DEFAULT_GEMINI_MODEL
  })
  return getSettingsStatus()
}

export function getHasShownWelcome(): boolean {
  return store.get('hasShownWelcome') ?? false
}

export function setHasShownWelcome(value: boolean): void {
  store.set('hasShownWelcome', value)
}

export function getPillPosition(): PillPosition | null {
  return store.get('pillPosition') ?? null
}

export function setPillPosition(position: PillPosition | null): void {
  store.set('pillPosition', position)
}

export function getIsPinned(): boolean {
  const pinned = store.get('isPinned')
  if (typeof pinned === 'boolean') {
    return pinned
  }
  return store.get('alwaysOnTop') ?? true
}

export function setIsPinnedSetting(value: boolean): void {
  store.set('isPinned', value)
}

export function buildCacheKey(owner: string, repo: string, commitSha: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}@${commitSha}`
}

export function getCachedAnalysis(
  owner: string,
  repo: string,
  commitSha: string
): CachedAnalysisEntry | null {
  const cache = store.get('cache') ?? {}
  const key = buildCacheKey(owner, repo, commitSha)
  return cache[key] ?? null
}

export function saveCachedAnalysis(entry: CachedAnalysisEntry): void {
  const cache = { ...(store.get('cache') ?? {}) }
  const key = buildCacheKey(entry.owner, entry.repo, entry.commitSha)
  cache[key] = entry

  const keys = Object.keys(cache)
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys.sort((a, b) => (cache[a]?.analyzedAt ?? 0) - (cache[b]?.analyzedAt ?? 0))
    const toRemove = keys.slice(0, keys.length - MAX_CACHE_ENTRIES)
    for (const oldKey of toRemove) {
      delete cache[oldKey]
    }
  }

  store.set('cache', cache)
}

export function clearAnalysisCache(): number {
  const cache = store.get('cache') ?? {}
  const count = Object.keys(cache).length
  store.set('cache', {})
  return count
}

export function getHistory(): HistoryItem[] {
  const cache = store.get('cache') ?? {}
  return Object.entries(cache)
    .map(([cacheKey, entry]) => ({
      cacheKey,
      owner: entry.owner,
      repo: entry.repo,
      commitSha: entry.commitSha,
      oneLiner: entry.result.one_liner,
      analyzedAt: entry.analyzedAt
    }))
    .sort((a, b) => b.analyzedAt - a.analyzedAt)
}

export function loadCachedAnalysisByKey(cacheKey: string): AnalyzeRepoSuccess | null {
  const cache = store.get('cache') ?? {}
  const entry = cache[cacheKey]
  if (!entry) return null

  return {
    ok: true,
    owner: entry.owner,
    repo: entry.repo,
    defaultBranch: entry.defaultBranch,
    commitSha: entry.commitSha,
    cached: true,
    analysisMode: entry.analysisMode,
    result: entry.result,
    analyzedAt: entry.analyzedAt
  }
}

export function deleteHistoryItem(cacheKey: string): boolean {
  const cache = { ...(store.get('cache') ?? {}) }
  if (!(cacheKey in cache)) {
    return false
  }
  delete cache[cacheKey]
  store.set('cache', cache)
  return true
}
