import { z } from 'zod'

export type RepoActivityStatus = 'active' | 'maintained' | 'slowing' | 'stale' | 'archived'
export type LicenseTier = 'permissive' | 'copyleft' | 'restrictive' | 'none'
export type SetupFrictionLevel = 'plug_and_play' | 'moderate' | 'heavy'
export type HealthVerdictBadge = 'Recommended' | 'Use With Caution' | 'Reference Only' | 'Archived'

export interface RepoHealthSignals {
  stars: number
  forks: number
  openIssuesCount: number
  pushedAt: string
  daysSinceLastPush: number
  archived: boolean
  isFork: boolean
  activityStatus: RepoActivityStatus
  licenseSpdx: string | null
  licenseName: string | null
  licenseTier: LicenseTier
  licenseDefaultPlainEnglish: string
  hasTests: boolean
  hasCi: boolean
  hasDocker: boolean
  hasEnvExample: boolean
  hasLockfile: boolean
  detectedManifests: string[]
}

export const RepoHealthCardSchema = z.object({
  verdict_badge: z.enum(['Recommended', 'Use With Caution', 'Reference Only', 'Archived']),
  verdict_one_liner: z.string().min(1),
  maintenance: z.object({
    status: z.enum(['active', 'maintained', 'slowing', 'stale', 'archived']),
    label: z.string().min(1),
    detail: z.string().min(1)
  }),
  license: z.object({
    spdx: z.string().min(1),
    tier: z.enum(['permissive', 'copyleft', 'restrictive', 'none']),
    plain_english: z.string().min(1)
  }),
  setup_friction: z.object({
    level: z.enum(['plug_and_play', 'moderate', 'heavy']),
    label: z.string().min(1),
    detail: z.string().min(1)
  }),
  maturity_signals: z.array(z.string().min(1)).max(4).default([]),
  red_flags: z
    .array(
      z.object({
        severity: z.enum(['warning', 'caution']),
        title: z.string().min(1),
        explanation: z.string().min(1)
      })
    )
    .max(3)
    .default([])
})

export type RepoHealthCard = z.infer<typeof RepoHealthCardSchema>

const PERMISSIVE_LICENSES_LOWER = new Set([
  'mit',
  'apache-2.0',
  'isc',
  'bsd-2-clause',
  'bsd-3-clause',
  'unlicense',
  'cc0-1.0',
  '0bsd'
])

const KNOWN_MANIFESTS_LOWER = new Map<string, string>([
  ['package.json', 'package.json'],
  ['pyproject.toml', 'pyproject.toml'],
  ['requirements.txt', 'requirements.txt'],
  ['cargo.toml', 'Cargo.toml'],
  ['go.mod', 'go.mod'],
  ['pom.xml', 'pom.xml'],
  ['build.gradle', 'build.gradle'],
  ['gemfile', 'Gemfile'],
  ['composer.json', 'composer.json']
])

export function computeRepoHealthSignals(
  input: {
    stars: number
    forks: number
    openIssuesCount: number
    pushedAt: string
    archived: boolean
    isFork: boolean
    licenseSpdx: string | null
    licenseName: string | null
    treePaths: Iterable<string>
  },
  nowMs = Date.now()
): RepoHealthSignals {
  const parsedPush = input.pushedAt ? Date.parse(input.pushedAt) : Number.NaN
  const daysSinceLastPush = Number.isFinite(parsedPush)
    ? Math.max(0, Math.floor((nowMs - parsedPush) / 86_400_000))
    : 999

  let activityStatus: RepoActivityStatus
  if (input.archived) {
    activityStatus = 'archived'
  } else if (daysSinceLastPush <= 30) {
    activityStatus = 'active'
  } else if (daysSinceLastPush <= 120) {
    activityStatus = 'maintained'
  } else if (daysSinceLastPush <= 365) {
    activityStatus = 'slowing'
  } else {
    activityStatus = 'stale'
  }

  const rawSpdx = input.licenseSpdx?.trim() || null
  const normalizedSpdx = rawSpdx && rawSpdx.toUpperCase() !== 'NOASSERTION' ? rawSpdx : null

  let licenseTier: LicenseTier
  let licenseDefaultPlainEnglish: string
  if (!normalizedSpdx) {
    licenseTier = 'none'
    licenseDefaultPlainEnglish = 'No license file found; standard copyright applies by default.'
  } else if (PERMISSIVE_LICENSES_LOWER.has(normalizedSpdx.toLowerCase())) {
    licenseTier = 'permissive'
    licenseDefaultPlainEnglish = `${normalizedSpdx} — Free for personal and commercial use with minimal conditions.`
  } else if (/GPL|AGPL|LGPL|MPL|EPL|EUPL/i.test(normalizedSpdx)) {
    licenseTier = 'copyleft'
    licenseDefaultPlainEnglish = `${normalizedSpdx} — Open-source copyleft license; derivative works may need to share source.`
  } else {
    licenseTier = 'restrictive'
    licenseDefaultPlainEnglish = `${normalizedSpdx} — Custom or source-available license; review terms before commercial use.`
  }

  let hasTests = false
  let hasCi = false
  let hasDocker = false
  let hasEnvExample = false
  let hasLockfile = false
  const rootManifests: string[] = []
  const shallowManifests: string[] = []
  const seenManifests = new Set<string>()

  for (const rawPath of input.treePaths) {
    const p = rawPath.replace(/\\/g, '/')
    if (/(^|\/)(test|tests|__tests__|spec|specs)\//i.test(p) || /\.(test|spec)\.[a-z0-9]+$/i.test(p)) {
      hasTests = true
    }
    if (
      p.startsWith('.github/workflows/') ||
      p === '.gitlab-ci.yml' ||
      p === '.circleci/config.yml'
    ) {
      hasCi = true
    }
    if (/(^|\/)(Dockerfile|docker-compose\.ya?ml)$/i.test(p)) {
      hasDocker = true
    }
    if (/(^|\/)\.env\.(example|template|sample)$/i.test(p)) {
      hasEnvExample = true
    }
    if (
      /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|uv\.lock|poetry\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/i.test(
        p
      )
    ) {
      hasLockfile = true
    }

    const parts = p.split('/')
    if (parts.length <= 2) {
      const fileName = parts[parts.length - 1] ?? ''
      const canonical = KNOWN_MANIFESTS_LOWER.get(fileName.toLowerCase())
      if (canonical && !seenManifests.has(canonical)) {
        seenManifests.add(canonical)
        if (parts.length === 1) {
          rootManifests.push(canonical)
        } else {
          shallowManifests.push(canonical)
        }
      }
    }
  }

  const detectedManifests = [...rootManifests, ...shallowManifests].slice(0, 4)

  return {
    stars: input.stars,
    forks: input.forks,
    openIssuesCount: input.openIssuesCount,
    pushedAt: input.pushedAt,
    daysSinceLastPush,
    archived: input.archived,
    isFork: input.isFork,
    activityStatus,
    licenseSpdx: normalizedSpdx,
    licenseName: input.licenseName,
    licenseTier,
    licenseDefaultPlainEnglish,
    hasTests,
    hasCi,
    hasDocker,
    hasEnvExample,
    hasLockfile,
    detectedManifests
  }
}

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
  mermaid_diagram: z.string(),
  repo_health: RepoHealthCardSchema.optional()
})

export const RepoAnalysisWithHealthSchema = RepoAnalysisResultSchema.extend({
  repo_health: RepoHealthCardSchema
})

export type RepoAnalysisResult = z.infer<typeof RepoAnalysisResultSchema>

export const PullRequestAnalysisResultSchema = z.object({
  kind: z.literal('pull_request').optional().default('pull_request'),
  pr_number: z.number().int().positive(),
  title: z.string().min(1),
  state_label: z.enum(['Open', 'Merged', 'Closed', 'Draft']),
  one_liner: z.string().min(1),
  why_it_matters: z.string().min(1),
  what_changed: z
    .array(
      z.object({
        area: z.string().min(1),
        plain_summary: z.string().min(1),
        files: z.array(z.string()).default([])
      })
    )
    .min(1)
    .max(6),
  risk_flags: z
    .array(
      z.object({
        severity: z.enum(['low', 'medium', 'high']),
        title: z.string().min(1),
        explanation: z.string().min(1)
      })
    )
    .max(5)
    .default([]),
  verdict: z.string().min(1),
  jargon_translator: z
    .array(
      z.object({
        term: z.string().min(1),
        plain_english: z.string().min(1)
      })
    )
    .max(10)
    .default([])
})

export type PullRequestAnalysisResult = z.infer<typeof PullRequestAnalysisResultSchema>

export const IssueAnalysisResultSchema = z.object({
  kind: z.literal('issue').optional().default('issue'),
  issue_number: z.number().int().positive(),
  title: z.string().min(1),
  resolution_status: z.enum([
    'open_unresolved',
    'workaround_found',
    'resolved',
    'needs_info',
    'stalled'
  ]),
  core_problem: z.string().min(1),
  workarounds_or_solutions: z
    .array(
      z.object({
        title: z.string().min(1),
        plain_steps: z.string().min(1),
        confirmed_working: z.boolean()
      })
    )
    .max(5)
    .default([]),
  key_perspectives: z
    .array(
      z.object({
        viewpoint: z.string().min(1),
        summary: z.string().min(1)
      })
    )
    .min(1)
    .max(5),
  current_status_summary: z.string().min(1),
  jargon_translator: z
    .array(
      z.object({
        term: z.string().min(1),
        plain_english: z.string().min(1)
      })
    )
    .max(10)
    .default([])
})

export type IssueAnalysisResult = z.infer<typeof IssueAnalysisResultSchema>

export const FileAnalysisResultSchema = z.object({
  kind: z.literal('file').optional().default('file'),
  file_name: z.string().min(1),
  file_path: z.string().min(1),
  one_liner: z.string().min(1),
  everyday_analogy: z.object({
    title: z.string().min(1),
    explanation: z.string().min(1)
  }),
  how_it_fits_in_project: z.string().min(1),
  key_parts: z
    .array(
      z.object({
        name: z.string().min(1),
        plain_explanation: z.string().min(1)
      })
    )
    .min(1)
    .max(8),
  connections: z.object({
    relies_on: z.array(z.string()).default([]),
    produces_or_serves: z.array(z.string()).default([])
  }),
  jargon_translator: z
    .array(
      z.object({
        term: z.string().min(1),
        plain_english: z.string().min(1)
      })
    )
    .max(10)
    .default([])
})

export type FileAnalysisResult = z.infer<typeof FileAnalysisResultSchema>

export type GitHubContextKind = 'repo' | 'pull_request' | 'issue' | 'file'

export interface GitHubPageContext {
  kind: GitHubContextKind
  owner: string
  repo: string
  normalizedRepoUrl: string
  pageUrl: string
  contextKey: string
  prNumber?: number
  issueNumber?: number
  ref?: string
  filePath?: string
  rawBlobSegments?: string[]
}

export const GitHubPageContextSchema = z.object({
  kind: z.enum(['repo', 'pull_request', 'issue', 'file']),
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  normalizedRepoUrl: z.string().trim().min(1),
  pageUrl: z.string().trim().min(1),
  contextKey: z.string().trim().min(1),
  prNumber: z.number().int().positive().optional(),
  issueNumber: z.number().int().positive().optional(),
  ref: z.string().optional(),
  filePath: z.string().optional(),
  rawBlobSegments: z.array(z.string()).optional()
})

export const AnalyzeContextRequestSchema = z.object({
  context: GitHubPageContextSchema,
  forceRefresh: z.boolean().optional().default(false)
})

export type AnalyzeContextRequest = z.input<typeof AnalyzeContextRequestSchema>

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
  contextKey: z.string().trim().optional(),
  question: z.string().trim().min(1).max(1000),
  history: z.array(RepoChatMessageSchema).max(20).optional().default([])
})

export type AskRepoQuestionRequest = z.input<typeof AskRepoQuestionRequestSchema>

export type AskRepoQuestionResponse =
  | { ok: true; answer: string }
  | { ok: false; message: string }

export interface HistoryItem {
  cacheKey: string
  kind: GitHubContextKind
  label: string
  owner: string
  repo: string
  commitSha?: string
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

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export function createRepoContext(owner: string, repo: string): GitHubPageContext {
  const normalizedRepoUrl = `https://github.com/${owner}/${repo}`
  return {
    kind: 'repo',
    owner,
    repo,
    normalizedRepoUrl,
    pageUrl: normalizedRepoUrl,
    contextKey: `repo:${owner.toLowerCase()}/${repo.toLowerCase()}`
  }
}

export function extractGitHubContextFromUrl(rawUrl: string): GitHubPageContext | null {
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

  const baseRef = buildValidatedRepoRef(segments[0], segments[1])
  if (!baseRef) {
    return null
  }

  const { owner, repo, normalizedUrl } = baseRef
  const rest = segments.slice(2)
  const lowerOwner = owner.toLowerCase()
  const lowerRepo = repo.toLowerCase()

  // Pull Request: /owner/repo/pull/{numericId}(/...)
  if (rest[0]?.toLowerCase() === 'pull' && rest[1] && /^\d+$/.test(rest[1])) {
    const prNumber = Number(rest[1])
    if (Number.isSafeInteger(prNumber) && prNumber > 0) {
      return {
        kind: 'pull_request',
        owner,
        repo,
        normalizedRepoUrl: normalizedUrl,
        pageUrl: `${normalizedUrl}/pull/${prNumber}`,
        contextKey: `pr:${lowerOwner}/${lowerRepo}#${prNumber}`,
        prNumber
      }
    }
  }

  // Issue: /owner/repo/issues/{numericId} (strictly digits)
  if (rest[0]?.toLowerCase() === 'issues' && rest[1] && /^\d+$/.test(rest[1])) {
    const issueNumber = Number(rest[1])
    if (Number.isSafeInteger(issueNumber) && issueNumber > 0) {
      return {
        kind: 'issue',
        owner,
        repo,
        normalizedRepoUrl: normalizedUrl,
        pageUrl: `${normalizedUrl}/issues/${issueNumber}`,
        contextKey: `issue:${lowerOwner}/${lowerRepo}#${issueNumber}`,
        issueNumber
      }
    }
  }

  // Single File: /owner/repo/blob/{ref}/{path...} (at least 2 segments after blob)
  if (rest[0]?.toLowerCase() === 'blob' && rest.length >= 3) {
    const rawBlobSegments = rest.slice(1).map(safeDecodeSegment)
    const ref = rawBlobSegments[0]
    const filePath = rawBlobSegments.slice(1).join('/')
    if (ref && filePath) {
      return {
        kind: 'file',
        owner,
        repo,
        normalizedRepoUrl: normalizedUrl,
        pageUrl: `${normalizedUrl}/blob/${rawBlobSegments.map(encodeURIComponent).join('/')}`,
        contextKey: `file:${lowerOwner}/${lowerRepo}@${ref}:${filePath}`,
        ref,
        filePath,
        rawBlobSegments
      }
    }
  }

  return createRepoContext(owner, repo)
}

export function extractGitHubRepoFromBrowserUrl(rawUrl: string): ParsedRepoRef | null {
  const ctx = extractGitHubContextFromUrl(rawUrl)
  if (!ctx) return null
  return {
    owner: ctx.owner,
    repo: ctx.repo,
    normalizedUrl: ctx.normalizedRepoUrl
  }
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
  | 'BINARY_FILE'
  | 'LLM_ERROR'
  | 'NETWORK_ERROR'

export interface AnalyzeRepoSuccess {
  ok: true
  kind?: 'repo'
  owner: string
  repo: string
  defaultBranch: string
  commitSha: string
  pageUrl?: string
  contextKey?: string
  cached: boolean
  analysisMode: AnalysisMode
  result: RepoAnalysisResult
  analyzedAt: number
}

export interface AnalyzePullRequestSuccess {
  ok: true
  kind: 'pull_request'
  owner: string
  repo: string
  prNumber: number
  pageUrl: string
  contextKey: string
  cached: boolean
  isLargePr: boolean
  result: PullRequestAnalysisResult
  analyzedAt: number
}

export interface AnalyzeIssueSuccess {
  ok: true
  kind: 'issue'
  owner: string
  repo: string
  issueNumber: number
  pageUrl: string
  contextKey: string
  cached: boolean
  result: IssueAnalysisResult
  analyzedAt: number
}

export interface AnalyzeFileSuccess {
  ok: true
  kind: 'file'
  owner: string
  repo: string
  ref: string
  filePath: string
  pageUrl: string
  contextKey: string
  cached: boolean
  result: FileAnalysisResult
  analyzedAt: number
}

export type AnalyzeContextSuccess =
  | AnalyzeRepoSuccess
  | AnalyzePullRequestSuccess
  | AnalyzeIssueSuccess
  | AnalyzeFileSuccess

export interface AnalyzeRepoError {
  ok: false
  code: AnalyzeRepoErrorCode
  message: string
  rateLimitResetMinutes?: number
}

export type AnalyzeRepoResponse = AnalyzeRepoSuccess | AnalyzeRepoError
export type AnalyzeContextResponse = AnalyzeContextSuccess | AnalyzeRepoError

export type AnalysisProgressStage = 'parsing' | 'metadata' | 'files' | 'synthesizing'

export interface AnalysisProgressEvent {
  stage: AnalysisProgressStage
  message: string
}

export interface CachedAnalysisEntry {
  kind?: GitHubContextKind
  label?: string
  owner: string
  repo: string
  defaultBranch?: string
  commitSha?: string
  prNumber?: number
  issueNumber?: number
  isLargePr?: boolean
  ref?: string
  filePath?: string
  pageUrl?: string
  contextKey?: string
  analysisMode?: AnalysisMode
  result:
    | RepoAnalysisResult
    | PullRequestAnalysisResult
    | IssueAnalysisResult
    | FileAnalysisResult
  analyzedAt: number
}

export interface WindowStatePayload {
  isExpanded: boolean
  isPinned: boolean
  activeContext: GitHubPageContext | null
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
  analyzeContext: (request: AnalyzeContextRequest) => Promise<AnalyzeContextResponse>
  onAnalysisProgress: (cb: (event: AnalysisProgressEvent) => void) => () => void
  expandPanel: () => Promise<WindowStatePayload>
  collapsePanel: () => Promise<WindowStatePayload>
  setDiagramViewerOpen: (open: boolean) => Promise<void>
  togglePin: () => Promise<boolean>
  getWindowState: () => Promise<WindowStatePayload>
  onWindowStateChanged: (cb: (state: WindowStatePayload) => void) => () => void
  onActiveRepoChanged: (cb: (context: GitHubPageContext | null) => void) => () => void
  onOpenSettingsRequested: (cb: () => void) => () => void
  movePill: (dx: number, dy: number) => Promise<void>
  savePillPosition: () => Promise<void>
  getSettings: () => Promise<SettingsStatus>
  saveSettings: (settings: AppSettingsInput) => Promise<SettingsStatus>
  clearCache: () => Promise<number>
  getHistory: () => Promise<HistoryItem[]>
  loadCachedAnalysis: (cacheKey: string) => Promise<AnalyzeContextSuccess | null>
  deleteHistoryItem: (cacheKey: string) => Promise<boolean>
  askRepoQuestion: (request: AskRepoQuestionRequest) => Promise<AskRepoQuestionResponse>
  openExternal: (url: string) => Promise<boolean>
  openDiagramPopout?: (mermaidCode: string, title?: string) => Promise<void>
}
