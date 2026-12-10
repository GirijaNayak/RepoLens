import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: true }
}))

import { BrowserWatcher, type BrowserWatcherEvent } from '../src/main/browserWatcher'
import {
  buildQaContents,
  executeWithBackoff,
  extractJsonString,
  formatAIErrorMessage,
  groundPullRequestFiles,
  groundSourceFiles
} from '../src/main/ai'
import {
  determineAnalysisMode,
  isBinaryFileExtension,
  isExcludedPath,
  isExcludedPrFile,
  parseGitHubUrl,
  selectCandidatePaths
} from '../src/main/github'
import {
  AppSettingsSchema,
  DEFAULT_GEMINI_MODEL,
  RepoAnalysisResultSchema,
  computeRepoHealthSignals,
  createRepoContext,
  detectProviderFromApiKey,
  extractGitHubContextFromUrl,
  extractGitHubRepoFromBrowserUrl,
  parseGitHubRepoFromWindowTitle,
  type PullRequestAnalysisResult,
  type RepoAnalysisResult
} from '../src/shared/types'

describe('parseGitHubUrl', () => {
  it('accepts valid GitHub URLs and shorthand forms', () => {
    expect(parseGitHubUrl('https://github.com/facebook/react')).toEqual({
      owner: 'facebook',
      repo: 'react',
      normalizedUrl: 'https://github.com/facebook/react'
    })

    expect(parseGitHubUrl('http://github.com/vercel/next.js/')).toEqual({
      owner: 'vercel',
      repo: 'next.js',
      normalizedUrl: 'https://github.com/vercel/next.js'
    })

    expect(parseGitHubUrl('github.com/expressjs/express.git')).toEqual({
      owner: 'expressjs',
      repo: 'express',
      normalizedUrl: 'https://github.com/expressjs/express'
    })

    expect(parseGitHubUrl('pallets/flask')).toEqual({
      owner: 'pallets',
      repo: 'flask',
      normalizedUrl: 'https://github.com/pallets/flask'
    })

    expect(parseGitHubUrl('https://github.com/facebook/react/tree/main/src')).toEqual({
      owner: 'facebook',
      repo: 'react',
      normalizedUrl: 'https://github.com/facebook/react'
    })
  })

  it('rejects non-GitHub URLs, empty strings, and invalid characters', () => {
    expect(parseGitHubUrl('https://gitlab.com/a/b')).toBeNull()
    expect(parseGitHubUrl('')).toBeNull()
    expect(parseGitHubUrl('   ')).toBeNull()
    expect(parseGitHubUrl('owner/repo with spaces')).toBeNull()
    expect(parseGitHubUrl('owner/repo$bad!')).toBeNull()
    expect(parseGitHubUrl('https://github.com/onlyowner')).toBeNull()
  })
})

describe('GitHub file filter and ranker', () => {
  it('excludes node_modules, lockfiles, and binary/image files', () => {
    expect(isExcludedPath('node_modules/react/index.js')).toBe(true)
    expect(isExcludedPath('packages/web/node_modules/lodash/fp.js')).toBe(true)
    expect(isExcludedPath('package-lock.json')).toBe(true)
    expect(isExcludedPath('yarn.lock')).toBe(true)
    expect(isExcludedPath('pnpm-lock.yaml')).toBe(true)
    expect(isExcludedPath('assets/logo.png')).toBe(true)
    expect(isExcludedPath('fonts/inter.woff2')).toBe(true)
    expect(isExcludedPath('dist/bundle.min.js')).toBe(true)

    expect(isExcludedPath('README.md')).toBe(false)
    expect(isExcludedPath('package.json')).toBe(false)
    expect(isExcludedPath('src/index.ts')).toBe(false)
  })

  it('ranks README.md and package.json ahead of src/index.ts and nested utility files', () => {
    const inputPaths = [
      'src/utils/deep/helpers/format.ts',
      'src/index.ts',
      'node_modules/foo/index.js',
      'package-lock.json',
      'assets/banner.png',
      'package.json',
      'README.md'
    ]

    const { analysisMode, candidatePaths } = selectCandidatePaths(inputPaths, false)
    expect(analysisMode).toBe('full')
    expect(candidatePaths).not.toContain('node_modules/foo/index.js')
    expect(candidatePaths).not.toContain('package-lock.json')
    expect(candidatePaths).not.toContain('assets/banner.png')

    const readmeIdx = candidatePaths.indexOf('README.md')
    const pkgIdx = candidatePaths.indexOf('package.json')
    const entryIdx = candidatePaths.indexOf('src/index.ts')
    const nestedIdx = candidatePaths.indexOf('src/utils/deep/helpers/format.ts')

    expect(readmeIdx).toBeGreaterThanOrEqual(0)
    expect(pkgIdx).toBeGreaterThanOrEqual(0)
    expect(entryIdx).toBeGreaterThan(pkgIdx)
    expect(entryIdx).toBeGreaterThan(readmeIdx)
    expect(nestedIdx).toBeGreaterThan(entryIdx)
  })

  it('triggers map_only mode when truncated is true or non-excluded files > 500', () => {
    expect(determineAnalysisMode(true, 12)).toBe('map_only')
    expect(determineAnalysisMode(false, 501)).toBe('map_only')
    expect(determineAnalysisMode(false, 500)).toBe('full')

    const manyFiles = Array.from({ length: 505 }, (_, i) => `src/module_${i}.ts`)
    manyFiles.push('README.md', 'package.json')
    const result = selectCandidatePaths(manyFiles, false)
    expect(result.analysisMode).toBe('map_only')
    expect(result.candidatePaths).toEqual(['README.md', 'package.json'])
  })
})

describe('groundSourceFiles', () => {
  it('strips hallucinated source_file paths while keeping valid tree paths intact', () => {
    const mockAnalysis: RepoAnalysisResult = {
      project_name: 'Demo Tool',
      one_liner: 'A simple helper that turns notes into checklists.',
      everyday_analogy: {
        title: 'Like a kitchen prep board',
        explanation: 'It organizes ingredients before cooking starts.'
      },
      who_is_this_for: ['Students', 'Writers'],
      key_capabilities: [
        {
          title: 'Fast sorting',
          plain_description: 'Groups items automatically.'
        }
      ],
      walkthrough_example: {
        scenario: 'Maya drops in her meeting notes.',
        steps: [
          {
            step_number: 1,
            title: 'Read the input',
            what_happens: 'Maya pastes text.',
            behind_the_scenes: 'The entry file reads her text.',
            source_file: './src/index.ts'
          },
          {
            step_number: 2,
            title: 'Save tasks',
            what_happens: 'Maya gets a clean list.',
            behind_the_scenes: 'Tasks are formatted for display.',
            source_file: 'src/nonexistent/ghostFile.ts'
          }
        ],
        final_result: 'Maya has a clear checklist.'
      },
      jargon_translator: [
        {
          term: 'Parser',
          plain_english: 'A reader that breaks text into pieces.'
        }
      ],
      mermaid_diagram: '```mermaid\nflowchart TD\n  A["Input"] --> B["Checklist"]\n```'
    }

    const validTree = new Set(['README.md', 'src/index.ts'])
    const sanitized = groundSourceFiles(mockAnalysis, validTree)

    expect(sanitized.walkthrough_example.steps[0].source_file).toBe('src/index.ts')
    expect(sanitized.walkthrough_example.steps[1].source_file).toBe('')
    expect(sanitized.mermaid_diagram).toBe('flowchart TD\n  A["Input"] --> B["Checklist"]')
  })
})

describe('AI provider defaults and Q&A contents', () => {
  it('defaults aiProvider to gemini and aiModel to gemini-3.5-flash-lite', () => {
    const parsed = AppSettingsSchema.parse({ aiApiKey: 'AIzaTestKey' })
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.5-flash-lite')
    expect(parsed.aiProvider).toBe('gemini')
    expect(parsed.aiModel).toBe('gemini-3.5-flash-lite')
    expect(parsed.aiCustomBaseUrl).toBe('')
  })

  it('guarantees the final item in Q&A contents has role user and caps history to 6 messages', () => {
    const longHistory = [
      { role: 'user' as const, text: 'q1' },
      { role: 'model' as const, text: 'a1' },
      { role: 'user' as const, text: 'q2' },
      { role: 'model' as const, text: 'a2' },
      { role: 'user' as const, text: 'q3' },
      { role: 'model' as const, text: 'a3' },
      { role: 'user' as const, text: 'q4-unanswered' }
    ]

    const contents = buildQaContents(longHistory, 'latest question')
    expect(contents.length).toBeLessThanOrEqual(7)
    expect(contents[contents.length - 1]).toEqual({
      role: 'user',
      parts: [{ text: 'latest question' }]
    })
    expect(contents[contents.length - 2]?.role).toBe('model')
  })
})

describe('extractGitHubRepoFromBrowserUrl', () => {
  it('accepts valid repo URLs including deep sub-pages and missing scheme', () => {
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/facebook/react')).toEqual({
      owner: 'facebook',
      repo: 'react',
      normalizedUrl: 'https://github.com/facebook/react'
    })

    expect(
      extractGitHubRepoFromBrowserUrl('https://github.com/facebook/react/blob/main/package.json')
    ).toEqual({
      owner: 'facebook',
      repo: 'react',
      normalizedUrl: 'https://github.com/facebook/react'
    })

    expect(
      extractGitHubRepoFromBrowserUrl('https://github.com/facebook/react/pull/1234')
    ).toEqual({
      owner: 'facebook',
      repo: 'react',
      normalizedUrl: 'https://github.com/facebook/react'
    })

    expect(extractGitHubRepoFromBrowserUrl('github.com/fastapi/fastapi')).toEqual({
      owner: 'fastapi',
      repo: 'fastapi',
      normalizedUrl: 'https://github.com/fastapi/fastapi'
    })
  })

  it('rejects GitHub root, profile-only, reserved routes, and non-GitHub URLs', () => {
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/')).toBeNull()
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/torvalds')).toBeNull()
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/settings/profile')).toBeNull()
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/notifications')).toBeNull()
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/explore')).toBeNull()
    expect(extractGitHubRepoFromBrowserUrl('https://github.com/issues')).toBeNull()
    expect(extractGitHubRepoFromBrowserUrl('https://google.com')).toBeNull()
  })
})

describe('parseGitHubRepoFromWindowTitle', () => {
  it('extracts owner/repo from typical GitHub browser window titles', () => {
    expect(
      parseGitHubRepoFromWindowTitle(
        'GitHub - vercel/next.js: The React Framework - Google Chrome'
      )
    ).toEqual({
      owner: 'vercel',
      repo: 'next.js',
      normalizedUrl: 'https://github.com/vercel/next.js'
    })

    expect(
      parseGitHubRepoFromWindowTitle('src/index.ts at main · fastapi/fastapi - Brave')
    ).toEqual({
      owner: 'fastapi',
      repo: 'fastapi',
      normalizedUrl: 'https://github.com/fastapi/fastapi'
    })

    expect(
      parseGitHubRepoFromWindowTitle('GirijaNayak/slcm-extension - Google Chrome')
    ).toEqual({
      owner: 'GirijaNayak',
      repo: 'slcm-extension',
      normalizedUrl: 'https://github.com/GirijaNayak/slcm-extension'
    })

    expect(parseGitHubRepoFromWindowTitle('owner/repo - Microsoft Edge')).toEqual({
      owner: 'owner',
      repo: 'repo',
      normalizedUrl: 'https://github.com/owner/repo'
    })
    expect(parseGitHubRepoFromWindowTitle('owner/repo - Mozilla Firefox')).toEqual({
      owner: 'owner',
      repo: 'repo',
      normalizedUrl: 'https://github.com/owner/repo'
    })
    expect(parseGitHubRepoFromWindowTitle('owner/repo - Opera')).toEqual({
      owner: 'owner',
      repo: 'repo',
      normalizedUrl: 'https://github.com/owner/repo'
    })
    expect(parseGitHubRepoFromWindowTitle('owner/repo - Vivaldi')).toEqual({
      owner: 'owner',
      repo: 'repo',
      normalizedUrl: 'https://github.com/owner/repo'
    })
    expect(parseGitHubRepoFromWindowTitle('owner/repo - Arc')).toEqual({
      owner: 'owner',
      repo: 'repo',
      normalizedUrl: 'https://github.com/owner/repo'
    })
  })

  it('returns null for non-repo browser window titles', () => {
    expect(parseGitHubRepoFromWindowTitle('GitHub - Google Chrome')).toBeNull()
    expect(parseGitHubRepoFromWindowTitle('Notifications - Google Chrome')).toBeNull()
    expect(parseGitHubRepoFromWindowTitle('settings/profile - Google Chrome')).toBeNull()
  })
})

describe('AI backoff retry and error formatting', () => {
  it('formats 503, 429, and auth errors cleanly without raw JSON', () => {
    expect(
      formatAIErrorMessage(
        new Error('{"error":{"code":503,"message":"High demand","status":"UNAVAILABLE"}}'),
        'gemini'
      )
    ).toBe('Gemini is temporarily experiencing high demand. Please click Retry in a few seconds.')

    expect(
      formatAIErrorMessage(
        new Error('{"error":{"code":429,"message":"Quota","status":"RESOURCE_EXHAUSTED"}}'),
        'groq'
      )
    ).toBe('Groq rate limit reached. Please wait a minute and try again.')

    expect(
      formatAIErrorMessage(
        new Error('{"error":{"code":401,"message":"Bad key","status":"API_KEY_INVALID"}}'),
        'openai'
      )
    ).toBe('Your OpenAI API key appears invalid. Please check it in Settings.')
  })

  it('retries 503 twice with 2s/4s backoff then falls back from gemini-3.5-flash-lite to gemini-3.8-flash', async () => {
    const modelsCalled: string[] = []
    const delays: number[] = []

    const result = await executeWithBackoff(
      'gemini',
      'gemini-3.5-flash-lite',
      async (modelName) => {
        modelsCalled.push(modelName)
        if (modelName === 'gemini-3.5-flash-lite') {
          throw new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}')
        }
        return 'ok-from-fallback'
      },
      async (ms) => {
        delays.push(ms)
      }
    )

    expect(result).toBe('ok-from-fallback')
    expect(modelsCalled).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash'
    ])
    expect(delays).toEqual([2000, 4000])
  })
})

describe('detectProviderFromApiKey', () => {
  it('detects provider prefixes accurately and returns null for unknown strings', () => {
    expect(detectProviderFromApiKey('  AIzaSyDemo123  ')).toBe('gemini')
    expect(detectProviderFromApiKey('sk-ant-api03-demo')).toBe('anthropic')
    expect(detectProviderFromApiKey('gsk_demo_groq_key')).toBe('groq')
    expect(detectProviderFromApiKey('sk-or-v1-demo-openrouter')).toBe('openrouter')
    expect(detectProviderFromApiKey('sk-proj-demo-openai')).toBe('openai')
    expect(detectProviderFromApiKey('unknown-token-123')).toBeNull()
    expect(detectProviderFromApiKey('')).toBeNull()
  })
})

describe('extractJsonString', () => {
  it('extracts valid JSON from fenced markdown blocks and conversational text', () => {
    const fenced = '```json\n{"project_name": "RepoLens", "count": 2}\n```'
    expect(JSON.parse(extractJsonString(fenced))).toEqual({
      project_name: 'RepoLens',
      count: 2
    })

    const conversational =
      'Sure! Here is the structured analysis you requested:\n```json\n{"a": 1, "nested": {"b": true}}\n```\nLet me know if you need anything else!'
    expect(JSON.parse(extractJsonString(conversational))).toEqual({
      a: 1,
      nested: { b: true }
    })

    const plainWrapped = 'Result: {"ok": true} — done.'
    expect(JSON.parse(extractJsonString(plainWrapped))).toEqual({ ok: true })
  })
})

describe('BrowserWatcher tab-return emission', () => {
  it('always emits non_github on leave and a fresh github_repo event on returning to the same repo', () => {
    const watcher = new BrowserWatcher()
    const events: BrowserWatcherEvent[] = []
    watcher.on('change', (evt: BrowserWatcherEvent) => {
      events.push(evt)
    })

    const feed = (payload: unknown) => {
      ;(watcher as unknown as { handleRawLine: (line: string) => void }).handleRawLine(
        JSON.stringify(payload)
      )
    }

    // 1. GitHub Tab A
    feed({
      type: 'github_repo',
      url: 'https://github.com/facebook/react',
      browser: 'chrome',
      title: 'facebook/react - Google Chrome'
    })
    // 2. Non-GitHub Tab
    feed({
      type: 'github_repo',
      url: '',
      browser: 'chrome',
      title: 'Google AI Studio - Google Chrome'
    })
    // 3. Return to GitHub Tab A
    feed({
      type: 'github_repo',
      url: 'https://github.com/facebook/react',
      browser: 'chrome',
      title: 'facebook/react - Google Chrome'
    })

    const expectedContext = createRepoContext('facebook', 'react')
    expect(events).toEqual([
      {
        type: 'github_repo',
        url: 'https://github.com/facebook/react',
        owner: 'facebook',
        repo: 'react',
        browser: 'chrome',
        context: expectedContext
      },
      { type: 'non_github' },
      {
        type: 'github_repo',
        url: 'https://github.com/facebook/react',
        owner: 'facebook',
        repo: 'react',
        browser: 'chrome',
        context: expectedContext
      }
    ])
  })

  it('emits fresh events when navigating from repo root to PR, issue, and file inside the same repo', () => {
    const watcher = new BrowserWatcher()
    const events: BrowserWatcherEvent[] = []
    watcher.on('change', (evt: BrowserWatcherEvent) => {
      events.push(evt)
    })

    const feed = (url: string) => {
      ;(watcher as unknown as { handleRawLine: (line: string) => void }).handleRawLine(
        JSON.stringify({
          type: 'github_repo',
          url,
          browser: 'chrome'
        })
      )
    }

    feed('https://github.com/fastapi/fastapi')
    feed('https://github.com/fastapi/fastapi/pull/42')
    feed('https://github.com/fastapi/fastapi/issues/101')
    feed('https://github.com/fastapi/fastapi/blob/master/fastapi/applications.py')

    expect(events).toHaveLength(4)
    expect(events.map((e) => (e.type === 'github_repo' ? e.context.contextKey : e.type))).toEqual([
      'repo:fastapi/fastapi',
      'pr:fastapi/fastapi#42',
      'issue:fastapi/fastapi#101',
      'file:fastapi/fastapi@master:fastapi/applications.py'
    ])
  })
})

describe('extractGitHubContextFromUrl', () => {
  it('classifies repo root, pull requests, issues, and blob files accurately', () => {
    const pr = extractGitHubContextFromUrl('https://github.com/facebook/react/pull/28123')
    expect(pr).toMatchObject({
      kind: 'pull_request',
      owner: 'facebook',
      repo: 'react',
      prNumber: 28123,
      contextKey: 'pr:facebook/react#28123'
    })

    const prFiles = extractGitHubContextFromUrl('https://github.com/facebook/react/pull/28123/files')
    expect(prFiles).toMatchObject({
      kind: 'pull_request',
      prNumber: 28123,
      contextKey: 'pr:facebook/react#28123'
    })

    const issue = extractGitHubContextFromUrl('https://github.com/vercel/next.js/issues/999')
    expect(issue).toMatchObject({
      kind: 'issue',
      owner: 'vercel',
      repo: 'next.js',
      issueNumber: 999,
      contextKey: 'issue:vercel/next.js#999'
    })

    // Non-numeric /issues and /issues/new must fall back to repo kind
    expect(extractGitHubContextFromUrl('https://github.com/vercel/next.js/issues')?.kind).toBe(
      'repo'
    )
    expect(
      extractGitHubContextFromUrl('https://github.com/vercel/next.js/issues/new')?.kind
    ).toBe('repo')

    const file = extractGitHubContextFromUrl(
      'https://github.com/fastapi/fastapi/blob/master/fastapi/applications.py'
    )
    expect(file).toMatchObject({
      kind: 'file',
      owner: 'fastapi',
      repo: 'fastapi',
      ref: 'master',
      filePath: 'fastapi/applications.py',
      contextKey: 'file:fastapi/fastapi@master:fastapi/applications.py'
    })

    const treeDir = extractGitHubContextFromUrl('https://github.com/fastapi/fastapi/tree/master/docs')
    expect(treeDir).toMatchObject({
      kind: 'repo',
      owner: 'fastapi',
      repo: 'fastapi',
      contextKey: 'repo:fastapi/fastapi'
    })
  })
})

describe('PR & file filters and PR grounding', () => {
  it('excludes lockfiles, minified assets, and binary extensions cleanly', () => {
    expect(isExcludedPrFile('package-lock.json')).toBe(true)
    expect(isExcludedPrFile('web/dist/bundle.min.js')).toBe(true)
    expect(isExcludedPrFile('src/main/index.ts')).toBe(false)

    expect(isBinaryFileExtension('assets/logo.png')).toBe(true)
    expect(isBinaryFileExtension('docs/guide.pdf')).toBe(true)
    expect(isBinaryFileExtension('src/App.tsx')).toBe(false)
  })

  it('strips hallucinated file paths from PR what_changed entries', () => {
    const samplePr: PullRequestAnalysisResult = {
      kind: 'pull_request',
      pr_number: 42,
      title: 'Fix auth timeout',
      state_label: 'Open',
      one_liner: 'Fixes premature login expiration on slow networks.',
      why_it_matters: 'Users will stay signed in reliably.',
      what_changed: [
        {
          area: 'Session handling',
          plain_summary: 'Increased refresh grace window.',
          files: ['src/auth/session.ts', 'src/does/not/exist.ts']
        }
      ],
      risk_flags: [],
      verdict: 'Low-risk stability improvement.',
      jargon_translator: []
    }

    const grounded = groundPullRequestFiles(samplePr, new Set(['src/auth/session.ts']))
    expect(grounded.what_changed[0].files).toEqual(['src/auth/session.ts'])
  })
})

describe('computeRepoHealthSignals & RepoAnalysisResultSchema backward compatibility', () => {
  const FIXED_NOW = Date.parse('2026-12-10T00:00:00Z')
  const isoDaysAgo = (days: number) => new Date(FIXED_NOW - days * 86_400_000).toISOString()

  it('always marks archived repos as archived even when pushed today', () => {
    const signals = computeRepoHealthSignals(
      {
        stars: 500,
        forks: 20,
        openIssuesCount: 5,
        pushedAt: isoDaysAgo(0),
        archived: true,
        isFork: false,
        licenseSpdx: 'MIT',
        licenseName: 'MIT License',
        treePaths: []
      },
      FIXED_NOW
    )
    expect(signals.activityStatus).toBe('archived')
    expect(signals.daysSinceLastPush).toBe(0)
  })

  it('classifies activity status accurately across push age thresholds', () => {
    const base = {
      stars: 10,
      forks: 2,
      openIssuesCount: 1,
      archived: false,
      isFork: false,
      licenseSpdx: 'MIT',
      licenseName: 'MIT License',
      treePaths: []
    }

    expect(
      computeRepoHealthSignals({ ...base, pushedAt: isoDaysAgo(5) }, FIXED_NOW).activityStatus
    ).toBe('active')
    expect(
      computeRepoHealthSignals({ ...base, pushedAt: isoDaysAgo(60) }, FIXED_NOW).activityStatus
    ).toBe('maintained')
    expect(
      computeRepoHealthSignals({ ...base, pushedAt: isoDaysAgo(200) }, FIXED_NOW).activityStatus
    ).toBe('slowing')
    expect(
      computeRepoHealthSignals({ ...base, pushedAt: isoDaysAgo(500) }, FIXED_NOW).activityStatus
    ).toBe('stale')
  })

  it('classifies permissive, copyleft, and missing licenses cleanly', () => {
    const base = {
      stars: 10,
      forks: 1,
      openIssuesCount: 0,
      pushedAt: isoDaysAgo(2),
      archived: false,
      isFork: false,
      treePaths: []
    }

    expect(
      computeRepoHealthSignals(
        { ...base, licenseSpdx: 'MIT', licenseName: 'MIT License' },
        FIXED_NOW
      ).licenseTier
    ).toBe('permissive')

    expect(
      computeRepoHealthSignals(
        { ...base, licenseSpdx: 'GPL-3.0', licenseName: 'GNU GPL v3.0' },
        FIXED_NOW
      ).licenseTier
    ).toBe('copyleft')

    expect(
      computeRepoHealthSignals({ ...base, licenseSpdx: null, licenseName: null }, FIXED_NOW)
        .licenseTier
    ).toBe('none')
  })

  it('detects tree-based maturity and setup signals accurately', () => {
    const signals = computeRepoHealthSignals(
      {
        stars: 1200,
        forks: 80,
        openIssuesCount: 12,
        pushedAt: isoDaysAgo(3),
        archived: false,
        isFork: false,
        licenseSpdx: 'Apache-2.0',
        licenseName: 'Apache License 2.0',
        treePaths: [
          'package.json',
          'package-lock.json',
          '.env.example',
          'Dockerfile',
          '.github/workflows/ci.yml',
          'tests/core.test.ts',
          'backend/requirements.txt'
        ]
      },
      FIXED_NOW
    )

    expect(signals.hasTests).toBe(true)
    expect(signals.hasCi).toBe(true)
    expect(signals.hasDocker).toBe(true)
    expect(signals.hasEnvExample).toBe(true)
    expect(signals.hasLockfile).toBe(true)
    expect(signals.detectedManifests).toEqual(['package.json', 'requirements.txt'])
  })

  it('parses both legacy cached repo results without repo_health and new results with repo_health', () => {
    const legacyBase = {
      project_name: 'Demo App',
      one_liner: 'Turns spreadsheets into clear daily reports automatically.',
      everyday_analogy: {
        title: 'Digital Accountant',
        explanation: 'Like an assistant that reads receipts and writes a clean summary.'
      },
      who_is_this_for: ['Operations leads', 'Small business owners'],
      key_capabilities: [{ title: 'Report builder', plain_description: 'Creates daily summaries.' }],
      walkthrough_example: {
        scenario: 'Upload a CSV to generate a summary.',
        steps: [
          {
            step_number: 1,
            title: 'Upload file',
            what_happens: 'User drops a CSV file.',
            behind_the_scenes: 'Parser reads rows.',
            source_file: 'src/index.ts'
          }
        ],
        final_result: 'A formatted summary appears.'
      },
      jargon_translator: [{ term: 'CSV', plain_english: 'A simple spreadsheet file.' }],
      mermaid_diagram: 'flowchart TD\nA["CSV"] --> B["Summary"]'
    }

    expect(RepoAnalysisResultSchema.safeParse(legacyBase).success).toBe(true)

    const withHealth = {
      ...legacyBase,
      repo_health: {
        verdict_badge: 'Recommended',
        verdict_one_liner: 'Actively maintained with a permissive license and simple setup.',
        maintenance: {
          status: 'active',
          label: 'Active (3d ago)',
          detail: 'Maintainers pushed updates earlier this week.'
        },
        license: {
          spdx: 'MIT',
          tier: 'permissive',
          plain_english: 'Free to use commercially or personally with attribution.'
        },
        setup_friction: {
          level: 'plug_and_play',
          label: 'Plug & Play',
          detail: 'Requires Node.js and a single npm install command.'
        },
        maturity_signals: ['Automated tests', 'GitHub Actions CI', 'Lockfile pinned'],
        red_flags: []
      }
    }

    const parsedWithHealth = RepoAnalysisResultSchema.safeParse(withHealth)
    expect(parsedWithHealth.success).toBe(true)
    if (parsedWithHealth.success) {
      expect(parsedWithHealth.data.repo_health?.verdict_badge).toBe('Recommended')
    }
  })
})
