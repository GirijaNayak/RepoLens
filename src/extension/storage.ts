import {
  AIProviderSchema,
  PROVIDER_CONFIGS,
  isLocalCustomBaseUrl,
  type AnalyzeContextSuccess,
  type AppSettings,
  type AppSettingsInput,
  type CachedAnalysisEntry,
  type FileAnalysisResult,
  type GitHubContextKind,
  type HistoryItem,
  type IssueAnalysisResult,
  type PullRequestAnalysisResult,
  type RepoAnalysisResult,
  type SettingsStatus
} from '../shared/types'
import { MAX_EXTENSION_CACHE_ENTRIES, pruneCacheEntries } from './helpers'

const SETTINGS_STORAGE_KEY = 'repolens_settings'
const CACHE_STORAGE_KEY = 'repolens_cache'
const HISTORY_STORAGE_KEY = 'repolens_history'

const DEFAULT_SETTINGS: AppSettings = {
  aiProvider: 'gemini',
  aiApiKey: '',
  aiModel: PROVIDER_CONFIGS.gemini.defaultModel,
  aiCustomBaseUrl: ''
}

export function buildRepoCacheKey(owner: string, repo: string, commitSha: string): string {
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

export function hasConfiguredApiAccess(settings: AppSettings): boolean {
  if (settings.aiApiKey.trim().length > 0) return true
  if (settings.aiProvider === 'custom' && isLocalCustomBaseUrl(settings.aiCustomBaseUrl)) {
    return true
  }
  return false
}

export async function getSettings(): Promise<AppSettings> {
  const data = await chrome.storage.local.get(SETTINGS_STORAGE_KEY)
  const raw = (data[SETTINGS_STORAGE_KEY] ?? {}) as Partial<AppSettings>

  const parsedProvider = AIProviderSchema.safeParse(raw.aiProvider)
  const aiProvider = parsedProvider.success ? parsedProvider.data : 'gemini'
  const aiApiKey = typeof raw.aiApiKey === 'string' ? raw.aiApiKey : ''
  const aiModel =
    typeof raw.aiModel === 'string' && raw.aiModel.trim()
      ? raw.aiModel.trim()
      : PROVIDER_CONFIGS[aiProvider].defaultModel
  const aiCustomBaseUrl = typeof raw.aiCustomBaseUrl === 'string' ? raw.aiCustomBaseUrl : ''

  return {
    aiProvider,
    aiApiKey,
    aiModel,
    aiCustomBaseUrl
  }
}

export async function getSettingsStatus(): Promise<SettingsStatus> {
  const settings = await getSettings()
  return {
    ...settings,
    hasApiKey: hasConfiguredApiAccess(settings)
  }
}

export async function saveSettings(input: AppSettingsInput): Promise<SettingsStatus> {
  const aiProvider = input.aiProvider ?? DEFAULT_SETTINGS.aiProvider
  const aiApiKey = (input.aiApiKey ?? '').trim()
  const aiModel = input.aiModel?.trim() || PROVIDER_CONFIGS[aiProvider].defaultModel
  const aiCustomBaseUrl = input.aiCustomBaseUrl?.trim() ?? ''

  const next: AppSettings = {
    aiProvider,
    aiApiKey,
    aiModel,
    aiCustomBaseUrl
  }

  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: next })

  return {
    ...next,
    hasApiKey: hasConfiguredApiAccess(next)
  }
}

function getEntryKind(entry: CachedAnalysisEntry): GitHubContextKind {
  if (entry.kind) return entry.kind
  if ('kind' in entry.result) return entry.result.kind
  return 'repo'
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

function getEntryOneLiner(entry: CachedAnalysisEntry, kind: GitHubContextKind): string {
  if (kind === 'issue') return (entry.result as IssueAnalysisResult).core_problem
  if (kind === 'pull_request') return (entry.result as PullRequestAnalysisResult).one_liner
  if (kind === 'file') return (entry.result as FileAnalysisResult).one_liner
  return (entry.result as RepoAnalysisResult).one_liner
}

function deriveHistoryFromCache(cache: Record<string, CachedAnalysisEntry>): HistoryItem[] {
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
        oneLiner: getEntryOneLiner(entry, kind),
        analyzedAt: entry.analyzedAt
      }
    })
    .sort((a, b) => b.analyzedAt - a.analyzedAt)
}

async function readCacheMap(): Promise<Record<string, CachedAnalysisEntry>> {
  const data = await chrome.storage.local.get(CACHE_STORAGE_KEY)
  const raw = data[CACHE_STORAGE_KEY]
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, CachedAnalysisEntry>
  }
  return {}
}

export async function getCachedEntryByKey(key: string): Promise<CachedAnalysisEntry | null> {
  const cache = await readCacheMap()
  return cache[key] ?? null
}

export async function saveCachedEntry(key: string, entry: CachedAnalysisEntry): Promise<void> {
  const current = await readCacheMap()
  const pruned = pruneCacheEntries({ ...current, [key]: entry }, MAX_EXTENSION_CACHE_ENTRIES)
  const history = deriveHistoryFromCache(pruned)

  await chrome.storage.local.set({
    [CACHE_STORAGE_KEY]: pruned,
    [HISTORY_STORAGE_KEY]: history
  })
}

export async function getHistory(): Promise<HistoryItem[]> {
  const data = await chrome.storage.local.get([HISTORY_STORAGE_KEY, CACHE_STORAGE_KEY])
  const rawHistory = data[HISTORY_STORAGE_KEY]
  if (Array.isArray(rawHistory)) {
    return rawHistory as HistoryItem[]
  }
  const cache = (data[CACHE_STORAGE_KEY] ?? {}) as Record<string, CachedAnalysisEntry>
  return deriveHistoryFromCache(cache)
}

export async function loadCachedAnalysisByKey(
  cacheKey: string
): Promise<AnalyzeContextSuccess | null> {
  const cache = await readCacheMap()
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
      contextKey:
        entry.contextKey || `pr:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}#${prNumber}`,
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
        entry.contextKey ||
        `issue:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}#${issueNumber}`,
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
      pageUrl:
        entry.pageUrl || `https://github.com/${entry.owner}/${entry.repo}/blob/${ref}/${filePath}`,
      contextKey:
        entry.contextKey ||
        `file:${entry.owner.toLowerCase()}/${entry.repo.toLowerCase()}@${ref}:${filePath}`,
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

export async function deleteHistoryItem(cacheKey: string): Promise<boolean> {
  const current = await readCacheMap()
  if (!(cacheKey in current)) {
    return false
  }
  const next = { ...current }
  delete next[cacheKey]
  const history = deriveHistoryFromCache(next)

  await chrome.storage.local.set({
    [CACHE_STORAGE_KEY]: next,
    [HISTORY_STORAGE_KEY]: history
  })
  return true
}

export async function clearAnalysisCache(): Promise<number> {
  const current = await readCacheMap()
  const count = Object.keys(current).length
  await chrome.storage.local.set({
    [CACHE_STORAGE_KEY]: {},
    [HISTORY_STORAGE_KEY]: []
  })
  return count
}
