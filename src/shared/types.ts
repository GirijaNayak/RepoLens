import { z } from 'zod'

export const RepoAnalysisResultSchema = z.object({
  project_name: z.string().min(1),
  one_liner: z.string().min(1),
  everyday_analogy: z.object({
    title: z.string().min(1),
    explanation: z.string().min(1)
  }),
  who_is_this_for: z.array(z.string().min(1)).min(1).max(6),
  key_capabilities: z
    .array(
      z.object({
        title: z.string().min(1),
        plain_description: z.string().min(1)
      })
    )
    .min(1)
    .max(7),
  walkthrough_example: z.object({
    scenario: z.string().min(1),
    steps: z
      .array(
        z.object({
          step_number: z.number().int().positive(),
          title: z.string().min(1),
          what_happens: z.string().min(1),
          behind_the_scenes: z.string().min(1),
          source_file: z.string()
        })
      )
      .min(1)
      .max(8),
    final_result: z.string().min(1)
  }),
  jargon_translator: z
    .array(
      z.object({
        term: z.string().min(1),
        plain_english: z.string().min(1)
      })
    )
    .min(1)
    .max(10),
  mermaid_diagram: z.string()
})

export type RepoAnalysisResult = z.infer<typeof RepoAnalysisResultSchema>

export const AnalyzeRepoRequestSchema = z.object({
  url: z.string().trim().min(1),
  forceRefresh: z.boolean().optional().default(false)
})

export type AnalyzeRepoRequest = z.input<typeof AnalyzeRepoRequestSchema>

export type AIProvider = 'gemini' | 'openai' | 'anthropic' | 'groq' | 'openrouter' | 'custom'

export const AIProviderSchema = z.enum([
  'gemini',
  'openai',
  'anthropic',
  'groq',
  'openrouter',
  'custom'
])

export interface ProviderConfig {
  label: string
  shortLabel: string
  defaultModel: string
  presets: readonly string[]
  maxCodeChars: number
}

export const PROVIDER_CONFIGS: Record<AIProvider, ProviderConfig> = {
  gemini: {
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    defaultModel: 'gemini-3.5-flash-lite',
    presets: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-pro'],
    maxCodeChars: 120_000
  },
  openai: {
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    presets: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    maxCodeChars: 100_000
  },
  anthropic: {
    label: 'Anthropic Claude',
    shortLabel: 'Anthropic',
    defaultModel: 'claude-haiku-4-5',
    presets: ['claude-haiku-4-5', 'claude-sonnet-4-5'],
    maxCodeChars: 100_000
  },
  groq: {
    label: 'Groq (Fast)',
    shortLabel: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    presets: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    maxCodeChars: 28_000
  },
  openrouter: {
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    defaultModel: 'google/gemini-2.5-flash',
    presets: ['google/gemini-2.5-flash', 'openai/gpt-4o-mini', 'anthropic/claude-3.5-haiku'],
    maxCodeChars: 90_000
  },
  custom: {
    label: 'Custom (OpenAI-Compatible)',
    shortLabel: 'Custom',
    defaultModel: 'deepseek-chat',
    presets: ['deepseek-chat', 'mistral-small-latest'],
    maxCodeChars: 60_000
  }
}

export const DEFAULT_GEMINI_MODEL = PROVIDER_CONFIGS.gemini.defaultModel

export function detectProviderFromApiKey(apiKey: string): AIProvider | null {
  const trimmed = apiKey.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('AIza')) return 'gemini'
  if (trimmed.startsWith('sk-ant-')) return 'anthropic'
  if (trimmed.startsWith('gsk_')) return 'groq'
  if (trimmed.startsWith('sk-or-')) return 'openrouter'
  if (trimmed.startsWith('sk-')) return 'openai'
  return null
}

export function isLocalCustomBaseUrl(baseUrl: string): boolean {
  const trimmed = baseUrl.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}

export const AppSettingsSchema = z.object({
  aiProvider: AIProviderSchema.optional().default('gemini'),
  aiApiKey: z.string().trim().default(''),
  aiModel: z.string().trim().optional().default(DEFAULT_GEMINI_MODEL),
  aiCustomBaseUrl: z.string().trim().optional().default('')
})

export type AppSettings = z.infer<typeof AppSettingsSchema>
export type AppSettingsInput = z.input<typeof AppSettingsSchema>

export const PillPositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite()
})

export type PillPosition = z.infer<typeof PillPositionSchema>

export const ExternalUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
    message: 'Only http and https URLs are allowed'
  })

export const CacheKeySchema = z.string().trim().min(1)

export const RepoChatMessageSchema = z.object({
  role: z.enum(['user', 'model']),
  text: z.string().trim().min(1)
})

export type RepoChatMessage = z.infer<typeof RepoChatMessageSchema>

export const AskRepoQuestionRequestSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  question: z.string().trim().min(1).max(1000),
  history: z.array(RepoChatMessageSchema).max(20).optional().default([])
})

export type AskRepoQuestionRequest = z.input<typeof AskRepoQuestionRequestSchema>

export type AskRepoQuestionResponse =
  | { ok: true; answer: string }
  | { ok: false; message: string }

export interface HistoryItem {
  cacheKey: string
  owner: string
  repo: string
  commitSha: string
  oneLiner: string
  analyzedAt: number
}

export interface ParsedRepoRef {
  owner: string
  repo: string
  normalizedUrl: string
}

const VALID_GITHUB_SEGMENT_RE = /^[a-zA-Z0-9_.-]+$/

const RESERVED_GITHUB_PATHS = new Set([
  'settings',
  'notifications',
  'explore',
  'marketplace',
  'topics',
  'trending',
  'orgs',
  'issues',
  'pulls',
  'search',
  'new',
  'login',
  'logout',
  'signup',
  'sponsors',
  'features',
  'enterprise',
  'pricing',
  'about',
  'collections',
  'events',
  'codespaces',
  'copilot',
  'dashboard',
  'stars',
  'watching',
  'organizations',
  'account',
  'sessions',
  'password_reset',
  'apps',
  'security',
  'advisories'
])

function buildValidatedRepoRef(rawOwner: string, rawRepo: string): ParsedRepoRef | null {
  const owner = rawOwner.trim()
  const repo = rawRepo.trim().replace(/\.git$/i, '')

  if (
    !owner ||
    !repo ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    RESERVED_GITHUB_PATHS.has(owner.toLowerCase()) ||
    !VALID_GITHUB_SEGMENT_RE.test(owner) ||
    !VALID_GITHUB_SEGMENT_RE.test(repo)
  ) {
    return null
  }

  return {
    owner,
    repo,
    normalizedUrl: `https://github.com/${owner}/${repo}`
  }
}

export function extractGitHubRepoFromBrowserUrl(rawUrl: string): ParsedRepoRef | null {
  const trimmed = rawUrl.trim()
  if (!trimmed || /\s/.test(trimmed)) {
    return null
  }

  const lower = trimmed.toLowerCase()
  const hasScheme = lower.startsWith('http://') || lower.startsWith('https://')
  const startsWithGitHubHost =
    lower.startsWith('github.com/') || lower.startsWith('www.github.com/')

  if (!hasScheme && !startsWithGitHubHost) {
    return null
  }

  const withScheme = hasScheme ? trimmed : `https://${trimmed}`

  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return null
  }

  const host = parsed.hostname.toLowerCase()
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)

  if (segments.length < 2) {
    return null
  }

  return buildValidatedRepoRef(segments[0], segments[1])
}

export function parseGitHubRepoFromWindowTitle(windowTitle: string): ParsedRepoRef | null {
  const trimmed = windowTitle.trim()
  if (!trimmed) return null

  const cleaned = trimmed
    .replace(
      /\s[-–—]\s(?:Google Chrome|Microsoft Edge|Brave Browser|Brave|Mozilla Firefox|Firefox|Opera|Vivaldi|Arc|Safari)(?:\s*[-–—].*)?$/i,
      ''
    )
    .trim()

  if (!cleaned) return null

  // Pattern 1: "... · owner/repo" (e.g. "src/index.ts at main · fastapi/fastapi")
  const dotMatch = cleaned.match(/·\s*([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/)
  if (dotMatch) {
    return buildValidatedRepoRef(dotMatch[1], dotMatch[2])
  }

  // Pattern 2: "GitHub - owner/repo..." (e.g. "GitHub - vercel/next.js: The React Framework")
  const githubDashMatch = cleaned.match(
    /\bGitHub\s*[-–—]\s*([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/i
  )
  if (githubDashMatch) {
    return buildValidatedRepoRef(githubDashMatch[1], githubDashMatch[2])
  }

  // Pattern 3: Leading "owner/repo: ..." or "owner/repo - ..." or standalone "owner/repo"
  const leadingMatch = cleaned.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)(?:\s*[:\-–—·]|$)/)
  if (leadingMatch) {
    return buildValidatedRepoRef(leadingMatch[1], leadingMatch[2])
  }

  return null
}

export function parseGitHubUrl(rawInput: string): ParsedRepoRef | null {
  const trimmed = rawInput.trim()
  if (!trimmed || /\s/.test(trimmed)) {
    return null
  }

  const lower = trimmed.toLowerCase()
  const looksLikeGitHubHost =
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('github.com/') ||
    lower.startsWith('www.github.com/')

  if (looksLikeGitHubHost) {
    const withScheme =
      lower.startsWith('http://') || lower.startsWith('https://')
        ? trimmed
        : `https://${trimmed}`

    let parsed: URL
    try {
      parsed = new URL(withScheme)
    } catch {
      return null
    }

    const host = parsed.hostname.toLowerCase()
    if (host !== 'github.com' && host !== 'www.github.com') {
      return null
    }

    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean)

    if (segments.length < 2) {
      return null
    }

    if (segments.length > 2) {
      const sub = segments[2].toLowerCase()
      const allowedSubpaths = new Set([
        'tree',
        'blob',
        'releases',
        'commit',
        'commits',
        'wiki',
        'pull',
        'issues'
      ])
      if (!allowedSubpaths.has(sub)) {
        return null
      }
    }

    return buildValidatedRepoRef(segments[0], segments[1])
  }

  const cleaned = trimmed.replace(/^\/+|\/+$/g, '')
  const segments = cleaned.split('/').filter(Boolean)
  if (segments.length < 2) {
    return null
  }

  if (/\.(com|org|net|io|dev|edu|gov)$/i.test(segments[0])) {
    return null
  }

  if (segments.length > 2) {
    const sub = segments[2].toLowerCase()
    if (sub !== 'tree' && sub !== 'blob') {
      return null
    }
  }

  return buildValidatedRepoRef(segments[0], segments[1])
}

export type AnalysisMode = 'full' | 'map_only'

export type AnalyzeRepoErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_URL'
  | 'NOT_FOUND'
  | 'RATE_LIMIT'
  | 'EMPTY_REPO'
  | 'LLM_ERROR'
  | 'NETWORK_ERROR'

export interface AnalyzeRepoSuccess {
  ok: true
  owner: string
  repo: string
  defaultBranch: string
  commitSha: string
  cached: boolean
  analysisMode: AnalysisMode
  result: RepoAnalysisResult
  analyzedAt: number
}

export interface AnalyzeRepoError {
  ok: false
  code: AnalyzeRepoErrorCode
  message: string
  rateLimitResetMinutes?: number
}

export type AnalyzeRepoResponse = AnalyzeRepoSuccess | AnalyzeRepoError

export type AnalysisProgressStage = 'parsing' | 'metadata' | 'files' | 'synthesizing'

export interface AnalysisProgressEvent {
  stage: AnalysisProgressStage
  message: string
}

export interface CachedAnalysisEntry {
  owner: string
  repo: string
  defaultBranch: string
  commitSha: string
  analysisMode: AnalysisMode
  result: RepoAnalysisResult
  analyzedAt: number
}

export interface WindowStatePayload {
  isExpanded: boolean
  isPinned: boolean
  activeRepo: ParsedRepoRef | null
}

export interface SettingsStatus {
  aiProvider: AIProvider
  aiApiKey: string
  aiModel: string
  aiCustomBaseUrl: string
  hasApiKey: boolean
}

export interface RepoLensAPI {
  analyzeRepo: (request: AnalyzeRepoRequest) => Promise<AnalyzeRepoResponse>
  onAnalysisProgress: (cb: (event: AnalysisProgressEvent) => void) => () => void
  expandPanel: () => Promise<WindowStatePayload>
  collapsePanel: () => Promise<WindowStatePayload>
  setDiagramViewerOpen: (open: boolean) => Promise<void>
  togglePin: () => Promise<boolean>
  getWindowState: () => Promise<WindowStatePayload>
  onWindowStateChanged: (cb: (state: WindowStatePayload) => void) => () => void
  onActiveRepoChanged: (cb: (repo: ParsedRepoRef | null) => void) => () => void
  onOpenSettingsRequested: (cb: () => void) => () => void
  movePill: (dx: number, dy: number) => Promise<void>
  savePillPosition: () => Promise<void>
  getSettings: () => Promise<SettingsStatus>
  saveSettings: (settings: AppSettingsInput) => Promise<SettingsStatus>
  clearCache: () => Promise<number>
  getHistory: () => Promise<HistoryItem[]>
  loadCachedAnalysis: (cacheKey: string) => Promise<AnalyzeRepoSuccess | null>
  deleteHistoryItem: (cacheKey: string) => Promise<boolean>
  askRepoQuestion: (request: AskRepoQuestionRequest) => Promise<AskRepoQuestionResponse>
  openExternal: (url: string) => Promise<boolean>
}
