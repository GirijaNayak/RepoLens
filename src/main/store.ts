import Store from 'electron-store'
import {
  AIProviderSchema,
  PROVIDER_CONFIGS,
  isLocalCustomBaseUrl,
  type AIProvider,
  type AnalyzeContextSuccess,
  type AppSettings,
  type CachedAnalysisEntry,
  type FileAnalysisResult,
  type GitHubContextKind,
  type HistoryItem,
  type IssueAnalysisResult,
  type PillPosition,
  type PullRequestAnalysisResult,
  type RepoAnalysisResult,
  type SettingsStatus
} from '../shared/types'

interface StoredSettings extends AppSettings {
  geminiApiKey?: string
  geminiModel?: string
}

interface StoreSchema {
  settings: StoredSettings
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
      aiProvider: 'gemini',
      aiApiKey: '',
      aiModel: PROVIDER_CONFIGS.gemini.defaultModel,
      aiCustomBaseUrl: ''
    },
    pillPosition: null,
    isPinned: true,
    hasShownWelcome: false,
    cache: {}
  }
})

function resolveProvider(raw?: unknown): AIProvider {
  const parsed = AIProviderSchema.safeParse(raw)
  return parsed.success ? parsed.data : 'gemini'
}

export function getSettings(): AppSettings {
  const saved = store.get('settings')

  // Automatic zero-friction migration from legacy geminiApiKey / geminiModel
  if (!saved?.aiApiKey?.trim() && saved?.geminiApiKey?.trim()) {
    const migrated: AppSettings = {
      aiProvider: 'gemini',
      aiApiKey: saved.geminiApiKey.trim(),
      aiModel: saved.geminiModel?.trim() || PROVIDER_CONFIGS.gemini.defaultModel,
      aiCustomBaseUrl: saved.aiCustomBaseUrl?.trim() ?? ''
    }
    store.set('settings', migrated)
    return migrated
  }

  const aiProvider = resolveProvider(saved?.aiProvider)
  return {
    aiProvider,
    aiApiKey: saved?.aiApiKey?.trim() ?? '',
    aiModel: saved?.aiModel?.trim() || PROVIDER_CONFIGS[aiProvider].defaultModel,
    aiCustomBaseUrl: saved?.aiCustomBaseUrl?.trim() ?? ''
  }
}

export function hasConfiguredApiAccess(settings: AppSettings): boolean {
  if (settings.aiApiKey.trim().length > 0) {
    return true
  }
  return settings.aiProvider === 'custom' && isLocalCustomBaseUrl(settings.aiCustomBaseUrl)
}

export function getSettingsStatus(): SettingsStatus {
  const settings = getSettings()
  return {
    aiProvider: settings.aiProvider,
    aiApiKey: settings.aiApiKey,
    aiModel: settings.aiModel,
    aiCustomBaseUrl: settings.aiCustomBaseUrl,
    hasApiKey: hasConfiguredApiAccess(settings)
  }
}

export function saveSettings(next: AppSettings): SettingsStatus {
  const aiProvider = resolveProvider(next.aiProvider)
  store.set('settings', {
    aiProvider,
    aiApiKey: next.aiApiKey.trim(),
    aiModel: next.aiModel?.trim() || PROVIDER_CONFIGS[aiProvider].defaultModel,
    aiCustomBaseUrl: next.aiCustomBaseUrl?.trim() ?? ''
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

export function buildPrCacheKey(
  owner: string,
  repo: string,
  prNumber: number,
  updatedAt: string
): string {
  return `pr:${owner.toLowerCase()}/${repo.toLowerCase()}#${prNumber}@${updatedAt}`
}

export function buildIssueCacheKey(
  owner: string,
  repo: string,
  issueNumber: number,
  updatedAt: string
): string {
  return `issue:${owner.toLowerCase()}/${repo.toLowerCase()}#${issueNumber}@${updatedAt}`
}

export function buildFileCacheKey(
  owner: string,
  repo: string,
  ref: string,
  filePath: string
): string {
  return `file:${owner.toLowerCase()}/${repo.toLowerCase()}@${ref}:${filePath}`
}

export function getCachedEntryByKey(key: string): CachedAnalysisEntry | null {
  const cache = store.get('cache') ?? {}
  return cache[key] ?? null
}

export function saveCachedEntry(key: string, entry: CachedAnalysisEntry): void {
  const cache = { ...(store.get('cache') ?? {}) }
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

export function getCachedAnalysis(
  owner: string,
  repo: string,
  commitSha: string
): CachedAnalysisEntry | null {
  return getCachedEntryByKey(buildCacheKey(owner, repo, commitSha))
}

export function saveCachedAnalysis(entry: CachedAnalysisEntry): void {
  const key = buildCacheKey(entry.owner, entry.repo, entry.commitSha ?? '')
  saveCachedEntry(key, entry)
}

export function clearAnalysisCache(): number {
  const cache = store.get('cache') ?? {}
  const count = Object.keys(cache).length
  store.set('cache', {})
  return count
}

function getEntryKind(entry: CachedAnalysisEntry): GitHubContextKind {
  if (entry.kind) return entry.kind
  if ('kind' in entry.result) {
    return entry.result.kind
  }
  return 'repo'
}

function getEntrySummaryLine(entry: CachedAnalysisEntry, kind: GitHubContextKind): string {
  if (kind === 'issue') {
    return (entry.result as IssueAnalysisResult).core_problem
  }
  if (kind === 'pull_request') {
    return (entry.result as PullRequestAnalysisResult).one_liner
  }
  if (kind === 'file') {
    return (entry.result as FileAnalysisResult).one_liner
  }
  return (entry.result as RepoAnalysisResult).one_liner
}

function getEntryLabel(entry: CachedAnalysisEntry, kind: GitHubContextKind): string {
  if (entry.label) return entry.label
  if (kind === 'pull_request' && entry.prNumber !== undefined) {
    return `${entry.owner}/${entry.repo} #${entry.prNumber}`
  }
  if (kind === 'issue' && entry.issueNumber !== undefined) {
    return `${entry.owner}/${entry.repo} #${entry.issueNumber}`
  }
  if (kind === 'file' && entry.filePath) {
    return entry.filePath
  }
  return `${entry.owner}/${entry.repo}`
}

export function getHistory(): HistoryItem[] {
  const cache = store.get('cache') ?? {}
  return Object.entries(cache)
    .map(([cacheKey, entry]) => {
      const kind = getEntryKind(entry)
      return {
        cacheKey,
        kind,
        label: getEntryLabel(entry, kind),
        owner: entry.owner,
        repo: entry.repo,
        commitSha: entry.commitSha,
        oneLiner: getEntrySummaryLine(entry, kind),
        analyzedAt: entry.analyzedAt
      }
    })
    .sort((a, b) => b.analyzedAt - a.analyzedAt)
}

export function loadCachedAnalysisByKey(cacheKey: string): AnalyzeContextSuccess | null {
  const cache = store.get('cache') ?? {}
  const entry = cache[cacheKey]
  if (!entry) return null

  const kind = getEntryKind(entry)

  if (kind === 'pull_request') {
    const prNumber = entry.prNumber ?? (entry.result as PullRequestAnalysisResult).pr_number
    return {
      ok: true,
      kind: 'pull_request',
      owner: entry.owner,
      repo: entry.repo,
      prNumber,
      pageUrl: entry.pageUrl || `https://github.com/${entry.owner}/${entry.repo}/pull/${prNumber}`,
      contextKey: entry.contextKey || `pr:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}#${prNumber}`,
      cached: true,
      isLargePr: Boolean(entry.isLargePr),
      result: entry.result as PullRequestAnalysisResult,
      analyzedAt: entry.analyzedAt
    }
  }

  if (kind === 'issue') {
    const issueNumber = entry.issueNumber ?? (entry.result as IssueAnalysisResult).issue_number
    return {
      ok: true,
      kind: 'issue',
      owner: entry.owner,
      repo: entry.repo,
      issueNumber,
      pageUrl:
        entry.pageUrl || `https://github.com/${entry.owner}/${entry.repo}/issues/${issueNumber}`,
      contextKey:
        entry.contextKey || `issue:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}#${issueNumber}`,
      cached: true,
      result: entry.result as IssueAnalysisResult,
      analyzedAt: entry.analyzedAt
    }
  }

  if (kind === 'file') {
    const fileResult = entry.result as FileAnalysisResult
    const ref = entry.ref || 'main'
    const filePath = entry.filePath || fileResult.file_path
    return {
      ok: true,
      kind: 'file',
      owner: entry.owner,
      repo: entry.repo,
      ref,
      filePath,
      pageUrl: entry.pageUrl || `https://github.com/${entry.owner}/${entry.repo}/blob/${ref}/${filePath}`,
      contextKey:
        entry.contextKey || `file:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}@${ref}:${filePath}`,
      cached: true,
      result: fileResult,
      analyzedAt: entry.analyzedAt
    }
  }

  return {
    ok: true,
    kind: 'repo',
    owner: entry.owner,
    repo: entry.repo,
    defaultBranch: entry.defaultBranch || 'main',
    commitSha: entry.commitSha || '',
    pageUrl: entry.pageUrl || `https://github.com/${entry.owner}/${entry.repo}`,
    contextKey:
      entry.contextKey || `repo:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}`,
    cached: true,
    analysisMode: entry.analysisMode || 'full',
    result: entry.result as RepoAnalysisResult,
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
