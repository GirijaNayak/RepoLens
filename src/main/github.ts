import {
  computeRepoHealthSignals,
  parseGitHubUrl,
  type AnalysisMode,
  type AnalyzeRepoError,
  type ParsedRepoRef,
  type RepoHealthSignals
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

const BINARY_FILE_EXTENSIONS = new Set([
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
  '.pyc'
])

const EXCLUDED_EXTENSIONS = new Set([
  ...BINARY_FILE_EXTENSIONS,
  '.map'
])

export function isBinaryFileExtension(filePath: string): boolean {
  const clean = filePath.split('?')[0].split('#')[0].toLowerCase()
  const dotIdx = clean.lastIndexOf('.')
  if (dotIdx === -1) return false
  return BINARY_FILE_EXTENSIONS.has(clean.slice(dotIdx))
}

export function isExcludedPrFile(filename: string): boolean {
  const normalized = filename.replace(/\\/g, '/')
  const parts = normalized.split('/')
  const dirs = parts.slice(0, -1)
  const fileName = (parts[parts.length - 1] ?? '').toLowerCase()

  for (const dir of dirs) {
    const lowerDir = dir.toLowerCase()
    if (lowerDir === 'vendor' || lowerDir === 'node_modules' || lowerDir === 'dist' || lowerDir === 'build') {
      return true
    }
  }

  if (EXCLUDED_EXACT_FILES.has(fileName)) {
    return true
  }

  if (fileName.includes('.min.')) {
    return true
  }

  return isBinaryFileExtension(fileName)
}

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
  stars: number
  forks: number
  openIssuesCount: number
  pushedAt: string
  archived: boolean
  isFork: boolean
  licenseSpdx: string | null
  licenseName: string | null
  healthSignals: RepoHealthSignals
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
    'User-Agent': 'RepoLens/1.0'
  }
  const token = githubToken?.trim()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

function parseRateLimitError(res: Response): AnalyzeRepoError | null {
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

    return {
      ok: false,
      code: 'RATE_LIMIT',
      rateLimitResetMinutes: resetMinutes,
      message: `GitHub's public rate limit was reached. Please try again in ${resetMinutes} minute${resetMinutes === 1 ? '' : 's'} (previously analyzed repos still load instantly from cache).`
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
  const encodedRef = commitSha
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedRef}/${encodedPath}`

  const headers: Record<string, string> = {
    'User-Agent': 'RepoLens/1.0'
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

  const rateErr = parseRateLimitError(repoRes)
  if (rateErr) return { ok: false, error: rateErr }

  if (repoRes.status === 404 || repoRes.status === 403) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NOT_FOUND',
        message:
          'Private repositories cannot be accessed. RepoLens can only summarize public GitHub repositories.'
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
    stargazers_count?: number
    forks_count?: number
    open_issues_count?: number
    pushed_at?: string | null
    updated_at?: string | null
    archived?: boolean
    fork?: boolean
    license?: { spdx_id?: string | null; name?: string | null } | null
  }

  if (repoJson.private === true) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NOT_FOUND',
        message:
          'Private repositories cannot be accessed. RepoLens can only summarize public GitHub repositories.'
      }
    }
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

  const commitRateErr = parseRateLimitError(commitRes)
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

  const stars = Number(repoJson.stargazers_count ?? 0)
  const forks = Number(repoJson.forks_count ?? 0)
  const openIssuesCount = Number(repoJson.open_issues_count ?? 0)
  const pushedAt = String(repoJson.pushed_at ?? repoJson.updated_at ?? '')
  const archived = Boolean(repoJson.archived)
  const isFork = Boolean(repoJson.fork)
  const licenseSpdx =
    repoJson.license?.spdx_id && repoJson.license.spdx_id !== 'NOASSERTION'
      ? String(repoJson.license.spdx_id)
      : null
  const licenseName = repoJson.license?.name ? String(repoJson.license.name) : null

  return {
    ok: true,
    metadata: {
      owner: ref.owner,
      repo: ref.repo,
      defaultBranch,
      description: repoJson.description ?? '',
      sizeKb: repoJson.size ?? 0,
      isPrivate: Boolean(repoJson.private),
      commitSha: commitJson.sha,
      stars,
      forks,
      openIssuesCount,
      pushedAt,
      archived,
      isFork,
      licenseSpdx,
      licenseName,
      healthSignals: computeRepoHealthSignals({
        stars,
        forks,
        openIssuesCount,
        pushedAt,
        archived,
        isFork,
        licenseSpdx,
        licenseName,
        treePaths: []
      })
    }
  }
}

export async function fetchRepoFiles(
  metadata: RepoMetadata,
  options?: { maxCodeChars?: number; githubToken?: string }
): Promise<{ ok: true; context: FetchedRepoContext } | { ok: false; error: AnalyzeRepoError }> {
  const maxCodeChars = options?.maxCodeChars ?? MAX_TOTAL_CHARS
  const githubToken = options?.githubToken
  const headers = buildGitHubHeaders(githubToken)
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

  const rateErr = parseRateLimitError(treeRes)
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
  const healthSignals = computeRepoHealthSignals({
    stars: metadata.stars,
    forks: metadata.forks,
    openIssuesCount: metadata.openIssuesCount,
    pushedAt: metadata.pushedAt,
    archived: metadata.archived,
    isFork: metadata.isFork,
    licenseSpdx: metadata.licenseSpdx,
    licenseName: metadata.licenseName,
    treePaths: allTreePaths
  })
  const enrichedMetadata: RepoMetadata = {
    ...metadata,
    healthSignals
  }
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
    if (totalChars >= maxCodeChars) {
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
      const remainingBudget = maxCodeChars - totalChars
      if (remainingBudget <= 200) {
        break
      }

      let content = file.content
      if (content.length > remainingBudget) {
        content = `${content.slice(0, Math.max(0, remainingBudget - 20))}\n... [TRUNCATED]`
      }

      collectedFiles.push({ path: file.path, content })
      totalChars += content.length

      if (totalChars >= maxCodeChars) {
        break
      }
    }
  }

  return {
    ok: true,
    context: {
      metadata: enrichedMetadata,
      analysisMode,
      directoryTreeSummary,
      files: collectedFiles,
      allTreePaths,
      totalNonExcludedFiles: nonExcluded.length,
      treeTruncated
    }
  }
}

export interface PullRequestChangedFile {
  filename: string
  status: string
  additions: number
  deletions: number
  patch: string
}

export interface FetchedPullRequestContext {
  owner: string
  repo: string
  prNumber: number
  title: string
  body: string
  state: 'open' | 'closed'
  merged: boolean
  draft: boolean
  author: string
  additions: number
  deletions: number
  changedFilesCount: number
  baseRef: string
  headRef: string
  updatedAt: string
  htmlUrl: string
  files: PullRequestChangedFile[]
  allChangedFilePaths: Set<string>
  isLargePr: boolean
}

export interface FetchedIssueContext {
  owner: string
  repo: string
  issueNumber: number
  title: string
  body: string
  state: 'open' | 'closed'
  stateReason: string | null
  labels: string[]
  author: string
  commentCount: number
  createdAt: string
  updatedAt: string
  htmlUrl: string
  formattedThread: string
}

export interface FetchedFileContext {
  owner: string
  repo: string
  resolvedRef: string
  filePath: string
  fileName: string
  pageUrl: string
  content: string
  readmeExcerpt: string
  truncated: boolean
}

function mapGitHubHttpError(res: Response, contextLabel: string): AnalyzeRepoError {
  const rateLimitErr = parseRateLimitError(res)
  if (rateLimitErr) {
    return rateLimitErr
  }

  if (res.status === 404 || res.status === 403) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message:
        'Private repositories cannot be accessed. RepoLens can only summarize public GitHub repositories.'
    }
  }

  return {
    ok: false,
    code: 'NETWORK_ERROR',
    message: `GitHub returned HTTP ${res.status} while loading ${contextLabel}.`
  }
}

export async function fetchPullRequestContext(
  owner: string,
  repo: string,
  prNumber: number,
  maxChars = MAX_TOTAL_CHARS,
  githubToken?: string
): Promise<{ ok: true; context: FetchedPullRequestContext } | { ok: false; error: AnalyzeRepoError }> {
  const headers = buildGitHubHeaders(githubToken)
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`

  let prRes: Response
  try {
    prRes = await fetch(baseUrl, { headers })
  } catch (err) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Unable to reach GitHub (${err instanceof Error ? err.message : 'network error'}).`
      }
    }
  }

  if (!prRes.ok) {
    return { ok: false, error: mapGitHubHttpError(prRes, `PR #${prNumber}`) }
  }

  const prJson = (await prRes.json()) as {
    title?: string
    body?: string | null
    state?: string
    merged?: boolean
    draft?: boolean
    user?: { login?: string } | null
    additions?: number
    deletions?: number
    changed_files?: number
    base?: { ref?: string } | null
    head?: { ref?: string } | null
    updated_at?: string
    html_url?: string
  }

  let filesRes: Response
  try {
    filesRes = await fetch(`${baseUrl}/files?per_page=30`, { headers })
  } catch (err) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Unable to load PR changed files (${err instanceof Error ? err.message : 'network error'}).`
      }
    }
  }

  if (!filesRes.ok) {
    return { ok: false, error: mapGitHubHttpError(filesRes, `PR #${prNumber} files`) }
  }

  const filesJson = (await filesRes.json()) as Array<{
    filename?: string
    status?: string
    additions?: number
    deletions?: number
    patch?: string
  }>

  const MAX_SINGLE_PATCH_CHARS = 6_000
  const changedFilesCount = prJson.changed_files ?? filesJson.length
  let isLargePr = changedFilesCount > 30
  let totalDiffChars = 0
  const files: PullRequestChangedFile[] = []
  const allChangedFilePaths = new Set<string>()

  for (const item of filesJson) {
    const filename = item.filename?.trim()
    if (!filename) continue
    allChangedFilePaths.add(filename)

    if (isExcludedPrFile(filename)) {
      continue
    }

    let patch = item.patch ?? ''
    if (patch.length > MAX_SINGLE_PATCH_CHARS) {
      patch = `${patch.slice(0, MAX_SINGLE_PATCH_CHARS)}\n... [TRUNCATED]`
      isLargePr = true
    }

    const remaining = maxChars - totalDiffChars
    if (remaining <= 200) {
      isLargePr = true
      if (patch.length > 0) {
        patch = '[PATCH OMITTED DUE TO SIZE BUDGET]'
      }
    } else if (patch.length > remaining) {
      patch = `${patch.slice(0, Math.max(0, remaining - 20))}\n... [TRUNCATED]`
      isLargePr = true
    }

    totalDiffChars += patch.length
    files.push({
      filename,
      status: item.status ?? 'modified',
      additions: item.additions ?? 0,
      deletions: item.deletions ?? 0,
      patch
    })
  }

  return {
    ok: true,
    context: {
      owner,
      repo,
      prNumber,
      title: prJson.title?.trim() || `Pull Request #${prNumber}`,
      body: (prJson.body ?? '').trim().slice(0, 8_000),
      state: prJson.state === 'closed' ? 'closed' : 'open',
      merged: Boolean(prJson.merged),
      draft: Boolean(prJson.draft),
      author: prJson.user?.login ?? 'unknown',
      additions: prJson.additions ?? 0,
      deletions: prJson.deletions ?? 0,
      changedFilesCount,
      baseRef: prJson.base?.ref ?? 'main',
      headRef: prJson.head?.ref ?? 'head',
      updatedAt: prJson.updated_at || new Date().toISOString(),
      htmlUrl: prJson.html_url || `https://github.com/${owner}/${repo}/pull/${prNumber}`,
      files,
      allChangedFilePaths,
      isLargePr
    }
  }
}

export async function fetchIssueContext(
  owner: string,
  repo: string,
  issueNumber: number,
  maxChars = MAX_TOTAL_CHARS,
  githubToken?: string
): Promise<{ ok: true; context: FetchedIssueContext } | { ok: false; error: AnalyzeRepoError }> {
  const headers = buildGitHubHeaders(githubToken)
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}`

  let issueRes: Response
  try {
    issueRes = await fetch(baseUrl, { headers })
  } catch (err) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NETWORK_ERROR',
        message: `Unable to reach GitHub (${err instanceof Error ? err.message : 'network error'}).`
      }
    }
  }

  if (!issueRes.ok) {
    return { ok: false, error: mapGitHubHttpError(issueRes, `Issue #${issueNumber}`) }
  }

  const issueJson = (await issueRes.json()) as {
    title?: string
    body?: string | null
    state?: string
    state_reason?: string | null
    labels?: Array<{ name?: string }>
    user?: { login?: string } | null
    comments?: number
    created_at?: string
    updated_at?: string
    html_url?: string
  }

  const commentCount = issueJson.comments ?? 0
  let rawComments: Array<{
    user?: { login?: string } | null
    created_at?: string
    body?: string | null
  }> = []

  if (commentCount > 0) {
    let commentsRes: Response
    try {
      commentsRes = await fetch(`${baseUrl}/comments?per_page=50`, { headers })
    } catch (err) {
      return {
        ok: false,
        error: {
          ok: false,
          code: 'NETWORK_ERROR',
          message: `Unable to load Issue #${issueNumber} comments (${err instanceof Error ? err.message : 'network error'}).`
        }
      }
    }

    if (!commentsRes.ok) {
      return { ok: false, error: mapGitHubHttpError(commentsRes, `Issue #${issueNumber} comments`) }
    }

    rawComments = (await commentsRes.json()) as typeof rawComments
  }

  const MAX_SINGLE_COMMENT_CHARS = 3_000
  const author = issueJson.user?.login ?? 'unknown'
  const createdAt = issueJson.created_at ?? ''
  const rawBody = (issueJson.body ?? '').trim() || '(No description provided)'
  const truncatedBody =
    rawBody.length > 8_000 ? `${rawBody.slice(0, 8_000)}\n... [TRUNCATED]` : rawBody
  const bodySection = `ISSUE BODY by @${author} (${createdAt}):\n${truncatedBody}`

  const formattedComments = rawComments.map((comment, idx) => {
    const commentAuthor = comment.user?.login ?? 'unknown'
    const ts = comment.created_at ?? ''
    const text = (comment.body ?? '').trim() || '(empty comment)'
    const capped =
      text.length > MAX_SINGLE_COMMENT_CHARS
        ? `${text.slice(0, MAX_SINGLE_COMMENT_CHARS)}\n... [TRUNCATED]`
        : text
    return `Comment #${idx + 1} by @${commentAuthor} (${ts}):\n${capped}`
  })

  let formattedThread = bodySection
  if (formattedComments.length > 0) {
    const fullAttempt = `${bodySection}\n\n---\n\n${formattedComments.join('\n\n')}`
    if (fullAttempt.length <= maxChars) {
      formattedThread = fullAttempt
    } else {
      // Keep issue body + earliest 5 comments + as many most-recent comments as fit in budget
      const earliest = formattedComments.slice(0, 5)
      const rest = formattedComments.slice(5)
      const recentKept: string[] = []
      let usedChars = bodySection.length + earliest.join('\n\n').length + 120

      for (let i = rest.length - 1; i >= 0; i--) {
        const entry = rest[i]
        if (usedChars + entry.length + 2 > maxChars) {
          break
        }
        recentKept.unshift(entry)
        usedChars += entry.length + 2
      }

      const omittedCount = rest.length - recentKept.length
      const parts = [bodySection, ...earliest]
      if (omittedCount > 0) {
        parts.push(`... [${omittedCount} middle comment(s) omitted for length] ...`)
      }
      parts.push(...recentKept)
      formattedThread = parts.join('\n\n').slice(0, maxChars)
    }
  }

  return {
    ok: true,
    context: {
      owner,
      repo,
      issueNumber,
      title: issueJson.title?.trim() || `Issue #${issueNumber}`,
      body: truncatedBody,
      state: issueJson.state === 'closed' ? 'closed' : 'open',
      stateReason: issueJson.state_reason ?? null,
      labels: (issueJson.labels ?? []).map((l) => l.name ?? '').filter(Boolean),
      author,
      commentCount,
      createdAt,
      updatedAt: issueJson.updated_at || createdAt || new Date().toISOString(),
      htmlUrl: issueJson.html_url || `https://github.com/${owner}/${repo}/issues/${issueNumber}`,
      formattedThread
    }
  }
}

export async function fetchFileContext(
  owner: string,
  repo: string,
  rawBlobSegments: string[],
  maxChars = MAX_TOTAL_CHARS,
  githubToken?: string
): Promise<{ ok: true; context: FetchedFileContext } | { ok: false; error: AnalyzeRepoError }> {
  if (rawBlobSegments.length < 2) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'INVALID_URL',
        message: 'Could not determine the file path from this GitHub URL.'
      }
    }
  }

  const candidateFileName = rawBlobSegments[rawBlobSegments.length - 1] ?? ''
  if (isBinaryFileExtension(candidateFileName)) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'BINARY_FILE',
        message:
          "Binary or media files cannot be explained as code. Click 'Summarize Whole Repo' to understand the project instead."
      }
    }
  }

  const maxSplitsToTry = Math.min(4, rawBlobSegments.length - 1)
  let resolvedRef = rawBlobSegments[0]
  let resolvedPath = rawBlobSegments.slice(1).join('/')
  let fileContent: string | null = null
  let lastStatus = 404

  for (let splitIdx = 1; splitIdx <= maxSplitsToTry; splitIdx++) {
    const candidateRef = rawBlobSegments.slice(0, splitIdx).join('/')
    const candidatePath = rawBlobSegments.slice(splitIdx).join('/')
    const encodedRef = candidateRef.split('/').map(encodeURIComponent).join('/')
    const encodedPath = candidatePath.split('/').map(encodeURIComponent).join('/')
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedRef}/${encodedPath}`

    try {
      const headers: Record<string, string> = { 'User-Agent': 'RepoLens/1.0' }
      if (githubToken?.trim()) {
        headers.Authorization = `Bearer ${githubToken.trim()}`
      }
      const res = await fetch(rawUrl, { headers })
      lastStatus = res.status
      if (res.ok) {
        fileContent = await res.text()
        resolvedRef = candidateRef
        resolvedPath = candidatePath
        break
      }
      if (res.status !== 404) {
        break
      }
    } catch (err) {
      return {
        ok: false,
        error: {
          ok: false,
          code: 'NETWORK_ERROR',
          message: `Could not fetch file contents (${err instanceof Error ? err.message : 'network error'}).`
        }
      }
    }
  }

  if (fileContent === null) {
    return {
      ok: false,
      error: {
        ok: false,
        code: 'NOT_FOUND',
        message:
          lastStatus === 404 || lastStatus === 403
            ? 'Private repositories cannot be accessed. RepoLens can only summarize public GitHub repositories.'
            : `GitHub returned HTTP ${lastStatus} while loading this file.`
      }
    }
  }

  // Best-effort zero-quota README fetch to understand wider repo context
  let readmeExcerpt = ''
  try {
    const readme = await fetchRawFile(owner, repo, resolvedRef, 'README.md', githubToken)
    if (readme?.content) {
      readmeExcerpt = readme.content.slice(0, 3_500)
    }
  } catch {
    // Non-fatal
  }

  const contentBudget = Math.max(1_000, maxChars - 4_000)
  let truncated = false
  if (fileContent.length > contentBudget) {
    fileContent = `${fileContent.slice(0, contentBudget)}\n... [TRUNCATED]`
    truncated = true
  }

  const pathParts = resolvedPath.split('/')
  const fileName = pathParts[pathParts.length - 1] || resolvedPath
  const encodedPageRef = resolvedRef.split('/').map(encodeURIComponent).join('/')
  const encodedPagePath = resolvedPath.split('/').map(encodeURIComponent).join('/')

  return {
    ok: true,
    context: {
      owner,
      repo,
      resolvedRef,
      filePath: resolvedPath,
      fileName,
      pageUrl: `https://github.com/${owner}/${repo}/blob/${encodedPageRef}/${encodedPagePath}`,
      content: fileContent,
      readmeExcerpt,
      truncated
    }
  }
}
