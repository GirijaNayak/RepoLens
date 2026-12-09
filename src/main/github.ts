import {
  parseGitHubUrl,
  type AnalysisMode,
  type AnalyzeRepoError,
  type ParsedRepoRef
} from '../shared/types'

export { parseGitHubUrl }

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'out',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
  '.github',
  'tests',
  'test',
  '__tests__'
])

const EXCLUDED_EXACT_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'cargo.lock',
  'poetry.lock',
  'go.sum',
  '.ds_store'
])

const EXCLUDED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.ico',
  '.webp',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.mp4',
  '.mp3',
  '.woff',
  '.woff2',
  '.ttf',
  '.exe',
  '.dll',
  '.so',
  '.pyc',
  '.map'
])

const TIER1_FILENAMES = new Set([
  'readme.md',
  'package.json',
  'requirements.txt',
  'pyproject.toml',
  'cargo.toml',
  'go.mod',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml'
])

const TIER2_BASENAMES = new Set(['index', 'main', 'app', 'server', 'routes'])
const TIER2_DIR_PREFIXES = ['api/', 'src/app/', 'cmd/', 'lib/']

const MAX_TOTAL_CHARS = 120_000
const MAX_SINGLE_FILE_CHARS = 15_000
const FETCH_BATCH_SIZE = 10
const MONOREPO_FILE_THRESHOLD = 500

export interface GitHubTreeItem {
  path: string
  type: 'blob' | 'tree' | 'commit' | string
  size?: number
}

export interface FetchedFileContent {
  path: string
  content: string
}

export interface RepoMetadata {
  owner: string
  repo: string
  defaultBranch: string
  description: string
  sizeKb: number
  isPrivate: boolean
  commitSha: string
}

export interface FetchedRepoContext {
  metadata: RepoMetadata
  analysisMode: AnalysisMode
  directoryTreeSummary: string
  files: FetchedFileContent[]
  allTreePaths: Set<string>
  totalNonExcludedFiles: number
  treeTruncated: boolean
}

function buildGitHubHeaders(githubToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'RepoPlain-Float/1.0'
  }
  const token = githubToken?.trim()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

function parseRateLimitError(res: Response, hasToken: boolean): AnalyzeRepoError | null {
  if (res.status !== 403 && res.status !== 429) {
    return null
  }

  const remaining = res.headers.get('x-ratelimit-remaining')
  const resetHeader = res.headers.get('x-ratelimit-reset')

  if (res.status === 429 || remaining === '0') {
    let resetMinutes = 15
    if (resetHeader) {
      const resetSec = Number(resetHeader)
      if (Number.isFinite(resetSec) && resetSec > 0) {
        resetMinutes = Math.max(1, Math.ceil((resetSec * 1000 - Date.now()) / 60_000))
      }
    }

    const tokenHint = hasToken
      ? 'Your GitHub token has hit the hourly rate limit.'
      : 'Add an optional GitHub Token in Settings to raise the limit from 60 to 5,000 requests/hr.'

    return {
      ok: false,
      code: 'RATE_LIMIT',
      rateLimitResetMinutes: resetMinutes,
      message: `GitHub API rate limit reached. Try again in about ${resetMinutes} minute${resetMinutes === 1 ? '' : 's'}. ${tokenHint}`
    }
  }

  return null
}

export function isExcludedPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/')
  const parts = normalized.split('/')
  const dirs = parts.slice(0, -1)
  const fileName = parts[parts.length - 1] ?? ''
  const lowerName = fileName.toLowerCase()

  for (const dir of dirs) {
    if (EXCLUDED_DIRS.has(dir.toLowerCase())) {
      return true
    }
  }

  if (EXCLUDED_EXACT_FILES.has(lowerName)) {
    return true
  }

  if (lowerName.endsWith('.min.js') || lowerName.endsWith('.min.css')) {
    return true
  }

  const dotIdx = lowerName.lastIndexOf('.')
  if (dotIdx !== -1) {
    const ext = lowerName.slice(dotIdx)
    if (EXCLUDED_EXTENSIONS.has(ext)) {
      return true
    }
  }

  return false
}

export function getFilePriority(filePath: string): { tier: number; depth: number } {
  const normalized = filePath.replace(/\\/g, '/')
  const parts = normalized.split('/')
  const depth = parts.length
  const fileName = (parts[parts.length - 1] ?? '').toLowerCase()
  const lowerPath = normalized.toLowerCase()

  if (TIER1_FILENAMES.has(fileName)) {
    // Prefer root-level README/manifests over nested ones
    return { tier: depth === 1 ? 1 : 1.5, depth }
  }

  const dotIdx = fileName.lastIndexOf('.')
  const baseName = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName
  if (
    TIER2_BASENAMES.has(baseName) ||
    TIER2_DIR_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))
  ) {
    return { tier: 2, depth }
  }

  return { tier: 3, depth }
}

export function determineAnalysisMode(
  treeTruncated: boolean,
  nonExcludedCount: number
): AnalysisMode {
  return treeTruncated || nonExcludedCount > MONOREPO_FILE_THRESHOLD ? 'map_only' : 'full'
}

export function selectCandidatePaths(
  allPaths: string[],
  treeTruncated: boolean
): {
  analysisMode: AnalysisMode
  nonExcluded: string[]
  candidatePaths: string[]
} {
  const nonExcluded = allPaths.filter((p) => !isExcludedPath(p))
  const analysisMode = determineAnalysisMode(treeTruncated, nonExcluded.length)

  if (analysisMode === 'map_only') {
    const candidatePaths = nonExcluded.filter((p) => {
      const lower = p.toLowerCase()
      const depth = p.split('/').length
      if (lower === 'readme.md') return true
      if (depth === 1 && TIER1_FILENAMES.has(lower)) return true
      return false
    })
    return { analysisMode, nonExcluded, candidatePaths }
  }

  const candidatePaths = [...nonExcluded].sort((a, b) => {
    const pa = getFilePriority(a)
    const pb = getFilePriority(b)
    if (pa.tier !== pb.tier) return pa.tier - pb.tier
    if (pa.depth !== pb.depth) return pa.depth - pb.depth
    return a.localeCompare(b)
  })

  return { analysisMode, nonExcluded, candidatePaths }
}

function buildDirectoryTreeSummary(paths: string[], maxDepth = 3, maxLines = 220): string {
  const entries = new Set<string>()

  for (const rawPath of paths) {
    const parts = rawPath.split('/')
    const limit = Math.min(parts.length, maxDepth)
    for (let i = 1; i <= limit; i++) {
      const sub = parts.slice(0, i).join('/')
      const isDir = i < parts.length
      entries.add(isDir ? `${sub}/` : sub)
    }
  }

  const sorted = Array.from(entries).sort((a, b) => a.localeCompare(b))
  if (sorted.length > maxLines) {
    return `${sorted.slice(0, maxLines).join('\n')}\n... (${sorted.length - maxLines} more entries)`
  }
  return sorted.join('\n')
}

async function fetchRawFile(
  owner: string,
  repo: string,
  commitSha: string,
  filePath: string,
  githubToken?: string
): Promise<FetchedFileContent | null> {
  const encodedPath = filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(commitSha)}/${encodedPath}`

  const headers: Record<string, string> = {
    'User-Agent': 'RepoPlain-Float/1.0'
  }
  if (githubToken?.trim()) {
    headers.Authorization = `Bearer ${githubToken.trim()}`
  }

  try {
    const res = await fetch(url, { headers })
    if (!res.ok) {
      return null
    }
    const text = await res.text()
    // Skip files with null bytes (binary disguised as text extension)
    if (text.includes('\u0000')) {
      return null
    }
    const truncated =
      text.length > MAX_SINGLE_FILE_CHARS
        ? `${text.slice(0, MAX_SINGLE_FILE_CHARS)}\n... [TRUNCATED]`
        : text
    return { path: filePath, content: truncated }
  } catch {
    return null
  }
}

export async function fetchRepoMetadataAndHead(
  ref: ParsedRepoRef,
  githubToken?: string
): Promise<{ ok: true; metadata: RepoMetadata } | { ok: false; error: AnalyzeRepoError }> {
  const headers = buildGitHubHeaders(githubToken)
  const hasToken = Boolean(githubToken?.trim())
  const repoUrl = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`

  let repoRes: Response
  try {
    repoRes = await fetch(repoUrl, { headers })
  } catch (err) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Could not reach GitHub (${err instanceof Error ? err.message : 'network error'}). Check your internet connection.`
      }
    }
  }

  const rateErr = parseRateLimitError(repoRes, hasToken)
  if (rateErr) return { ok: false, error: rateErr }

  if (repoRes.status === 404) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NOT_FOUND',
        message: 'Repository not found. Make sure the URL is correct and the repo is public.'
      }
    }
  }

  if (repoRes.status === 403) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NOT_FOUND',
        message: 'Access denied to this repository. Make sure it is public or provide a valid GitHub Token in Settings.'
      }
    }
  }

  if (repoRes.status === 409) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'EMPTY_REPO',
        message: 'This repository is empty and has no code to analyze.'
      }
    }
  }

  if (!repoRes.ok) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `GitHub returned HTTP ${repoRes.status} while loading repository metadata.`
      }
    }
  }

  const repoJson = (await repoRes.json()) as {
    default_branch?: string
    description?: string | null
    size?: number
    private?: boolean
  }

  const defaultBranch = repoJson.default_branch || 'main'
  const commitUrl = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/commits/${encodeURIComponent(defaultBranch)}`

  let commitRes: Response
  try {
    commitRes = await fetch(commitUrl, { headers })
  } catch (err) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Could not fetch latest commit (${err instanceof Error ? err.message : 'network error'}).`
      }
    }
  }

  const commitRateErr = parseRateLimitError(commitRes, hasToken)
  if (commitRateErr) return { ok: false, error: commitRateErr }

  if (commitRes.status === 409 || commitRes.status === 404 || commitRes.status === 422) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'EMPTY_REPO',
        message: 'This repository is empty and has no code to analyze.'
      }
    }
  }

  if (!commitRes.ok) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `GitHub returned HTTP ${commitRes.status} while checking latest commit.`
      }
    }
  }

  const commitJson = (await commitRes.json()) as { sha?: string }
  if (!commitJson.sha) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'EMPTY_REPO',
        message: 'This repository is empty and has no code to analyze.'
      }
    }
  }

  return {
    ok: true,
    metadata: {
      owner: ref.owner,
      repo: ref.repo,
      defaultBranch,
      description: repoJson.description ?? '',
      sizeKb: repoJson.size ?? 0,
      isPrivate: Boolean(repoJson.private),
      commitSha: commitJson.sha
    }
  }
}

export async function fetchRepoFiles(
  metadata: RepoMetadata,
  githubToken?: string
): Promise<{ ok: true; context: FetchedRepoContext } | { ok: false; error: AnalyzeRepoError }> {
  const headers = buildGitHubHeaders(githubToken)
  const hasToken = Boolean(githubToken?.trim())
  const treeUrl = `https://api.github.com/repos/${encodeURIComponent(metadata.owner)}/${encodeURIComponent(metadata.repo)}/git/trees/${encodeURIComponent(metadata.commitSha)}?recursive=1`

  let treeRes: Response
  try {
    treeRes = await fetch(treeUrl, { headers })
  } catch (err) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Failed to fetch repository file tree (${err instanceof Error ? err.message : 'network error'}).`
      }
    }
  }

  const rateErr = parseRateLimitError(treeRes, hasToken)
  if (rateErr) return { ok: false, error: rateErr }

  if (treeRes.status === 409) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'EMPTY_REPO',
        message: 'This repository is empty and has no code to analyze.'
      }
    }
  }

  if (!treeRes.ok) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `GitHub returned HTTP ${treeRes.status} while reading file tree.`
      }
    }
  }

  const treeJson = (await treeRes.json()) as {
    truncated?: boolean
    tree?: GitHubTreeItem[]
  }

  const blobs = (treeJson.tree ?? []).filter((item) => item.type === 'blob' && Boolean(item.path))
  if (blobs.length === 0) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'EMPTY_REPO',
        message: 'This repository is empty and has no code to analyze.'
      }
    }
  }

  const allPaths = blobs.map((b) => b.path)
  const allTreePaths = new Set(allPaths)
  const treeTruncated = Boolean(treeJson.truncated)
  const { analysisMode, nonExcluded, candidatePaths } = selectCandidatePaths(
    allPaths,
    treeTruncated
  )

  const directoryTreeSummary = buildDirectoryTreeSummary(
    nonExcluded.length > 0 ? nonExcluded : allPaths,
    3
  )

  const collectedFiles: FetchedFileContent[] = []
  let totalChars = 0

  for (let i = 0; i < candidatePaths.length; i += FETCH_BATCH_SIZE) {
    if (totalChars >= MAX_TOTAL_CHARS) {
      break
    }

    const batch = candidatePaths.slice(i, i + FETCH_BATCH_SIZE)
    const results = await Promise.all(
      batch.map((filePath) =>
        fetchRawFile(metadata.owner, metadata.repo, metadata.commitSha, filePath, githubToken)
      )
    )

    for (const file of results) {
      if (!file) continue
      const remainingBudget = MAX_TOTAL_CHARS - totalChars
      if (remainingBudget <= 200) {
        break
      }

      let content = file.content
      if (content.length > remainingBudget) {
        content = `${content.slice(0, Math.max(0, remainingBudget - 20))}\n... [TRUNCATED]`
      }

      collectedFiles.push({ path: file.path, content })
      totalChars += content.length

      if (totalChars >= MAX_TOTAL_CHARS) {
        break
      }
    }
  }

  return {
    ok: true,
    context: {
      metadata,
      analysisMode,
      directoryTreeSummary,
      files: collectedFiles,
      allTreePaths,
      totalNonExcludedFiles: nonExcluded.length,
      treeTruncated
    }
  }
}
