import { describe, expect, it } from 'vitest'
import {
  buildExportFilename,
  estimateTokenCount,
  formatAgentContextMarkdown,
  formatLlmsTxt,
  type AgentExportInput
} from '../src/shared/agentExport'
import type {
  FileAnalysisResult,
  IssueAnalysisResult,
  PullRequestAnalysisResult,
  RepoAnalysisResult
} from '../src/shared/types'

const BASE_REPO_RESULT: RepoAnalysisResult = {
  project_name: 'RepoLens',
  one_liner: 'Explains public GitHub pages in plain English without jargon.',
  everyday_analogy: {
    title: 'Pocket Tour Guide',
    explanation: 'Like a local guide who translates street signs and maps into everyday stories.'
  },
  who_is_this_for: ['Product managers', 'New contributors'],
  key_capabilities: [
    { title: 'Plain-English summaries', plain_description: 'Turns codebases into clear guides.' },
    { title: 'Flow diagrams', plain_description: 'Visualizes how parts connect.' }
  ],
  walkthrough_example: {
    scenario: 'User clicks the widget on a repository page.',
    steps: [
      {
        step_number: 1,
        title: 'Detect URL',
        what_happens: 'User opens a repo tab.',
        behind_the_scenes: 'Watcher parses the address bar.',
        source_file: 'src/main/window.ts'
      },
      {
        step_number: 2,
        title: 'Fetch Tree',
        what_happens: 'App requests summary.',
        behind_the_scenes: 'GitHub client fetches files.',
        source_file: 'src/shared/github.ts'
      },
      {
        step_number: 3,
        title: 'Cache & Reuse',
        what_happens: 'Summary loads.',
        behind_the_scenes: 'Reads local cache and entry point.',
        source_file: 'src/main/window.ts'
      }
    ],
    final_result: 'User reads a clear explanation.'
  },
  jargon_translator: [{ term: 'IPC', plain_english: 'Message channel between app layers.' }],
  mermaid_diagram: 'flowchart TD\nA["Tab"] --> B["Summary"]'
}

const REPO_WITH_HEALTH_INPUT: AgentExportInput = {
  kind: 'repo',
  owner: 'vercel',
  repo: 'next.js',
  pageUrl: 'https://github.com/vercel/next.js',
  commitSha: 'abcdef1234567890',
  result: {
    ...BASE_REPO_RESULT,
    repo_health: {
      verdict_badge: 'Recommended',
      verdict_one_liner: 'Actively maintained with permissive MIT licensing.',
      maintenance: {
        status: 'active',
        label: 'Active (2d ago)',
        detail: 'Maintainers pushed commits two days ago.'
      },
      license: {
        spdx: 'MIT',
        tier: 'permissive',
        plain_english: 'Free for commercial and personal use with attribution.'
      },
      setup_friction: {
        level: 'moderate',
        label: 'Moderate Setup',
        detail: 'Requires Node.js 20+ and npm install.'
      },
      maturity_signals: ['Automated tests', 'GitHub Actions CI'],
      red_flags: [
        {
          severity: 'caution',
          title: 'Large monorepo footprint',
          explanation: 'Full local builds require substantial memory.'
        }
      ]
    }
  }
}

const LEGACY_REPO_INPUT: AgentExportInput = {
  kind: 'repo',
  owner: 'vercel',
  repo: 'next.js',
  pageUrl: 'https://github.com/vercel/next.js',
  result: BASE_REPO_RESULT
}

const PR_INPUT: AgentExportInput = {
  kind: 'pull_request',
  owner: 'facebook',
  repo: 'react',
  pageUrl: 'https://github.com/facebook/react/pull/42',
  result: {
    kind: 'pull_request',
    pr_number: 42,
    title: 'Improve scheduler batching',
    state_label: 'Open',
    one_liner: 'Batches consecutive state updates to reduce extra renders.',
    why_it_matters: 'Screens stay responsive during rapid user typing.',
    what_changed: [
      {
        area: 'Update queue',
        plain_summary: 'Groups back-to-back updates into one pass.',
        files: ['packages/react/src/queue.ts', 'packages/react/src/flush.ts']
      }
    ],
    risk_flags: [
      {
        severity: 'high',
        title: 'Timing change in legacy listeners',
        explanation: 'Old synchronous listeners may observe batched state slightly later.'
      }
    ],
    verdict: 'Worth testing with legacy forms before merging.',
    jargon_translator: [{ term: 'Batching', plain_english: 'Combining updates into one turn.' }]
  } satisfies PullRequestAnalysisResult
}

const ISSUE_INPUT: AgentExportInput = {
  kind: 'issue',
  owner: 'fastapi',
  repo: 'fastapi',
  pageUrl: 'https://github.com/fastapi/fastapi/issues/99',
  result: {
    kind: 'issue',
    issue_number: 99,
    title: 'Timeout on large uploads',
    resolution_status: 'workaround_found',
    core_problem: 'Uploads above 50 MB time out when reverse proxies wait for full buffering.',
    workarounds_or_solutions: [
      {
        title: 'Stream chunks directly',
        plain_steps: 'Iterate file chunks instead of reading everything into memory.',
        confirmed_working: true
      },
      {
        title: 'Raise proxy timeout',
        plain_steps: 'Set proxy_read_timeout to 300s.',
        confirmed_working: false
      }
    ],
    key_perspectives: [
      {
        viewpoint: 'Maintainers',
        summary: 'Default buffering avoids breaking simple handlers.'
      }
    ],
    current_status_summary: 'Users confirm chunked streaming avoids the timeout.',
    jargon_translator: []
  } satisfies IssueAnalysisResult
}

const FILE_INPUT: AgentExportInput = {
  kind: 'file',
  owner: 'pallets',
  repo: 'flask',
  pageUrl: 'https://github.com/pallets/flask/blob/main/src/flask/app.py',
  result: {
    kind: 'file',
    file_name: 'app.py',
    file_path: 'src/flask/app.py',
    one_liner: 'Central router that matches incoming web requests to handler functions.',
    everyday_analogy: {
      title: 'Hotel Front Desk',
      explanation: 'Greets every visitor and points them to the right room.'
    },
    how_it_fits_in_project: 'Everything in Flask routes requests through this core class.',
    key_parts: [
      {
        name: 'Flask.wsgi_app',
        plain_explanation: 'Receives raw web requests and dispatches responses.'
      }
    ],
    connections: {
      relies_on: ['Werkzeug request helpers'],
      produces_or_serves: ['HTTP responses to web servers']
    },
    jargon_translator: []
  } satisfies FileAnalysisResult
}

describe('agentExport formatters and helpers', () => {
  it('formats repo AGENTS.md with health constraints, Mermaid, and sorted deduplicated file index', () => {
    const md = formatAgentContextMarkdown(REPO_WITH_HEALTH_INPUT)

    expect(md).toContain('# AGENTS.md — vercel/next.js')
    expect(md).toContain('Commit: abcdef1')
    expect(md).toContain('## Repository Health & Constraints')
    expect(md).toContain('- **Verdict:** Recommended')
    expect(md).toContain('[CAUTION] Large monorepo footprint')
    expect(md).toContain('```mermaid\nflowchart TD')
    expect(md).toContain('## Grounded File Index')

    // Grounded file index should be sorted and deduplicated (src/main/window.ts appears once)
    const indexSection = md.split('## Grounded File Index')[1].split('## Domain Glossary')[0]
    expect(indexSection.match(/src\/main\/window\.ts/g)).toHaveLength(1)
    expect(indexSection.indexOf('src/main/window.ts')).toBeLessThan(
      indexSection.indexOf('src/shared/github.ts')
    )
  })

  it('omits Repository Health & Constraints cleanly for legacy cached repos without repo_health', () => {
    const md = formatAgentContextMarkdown(LEGACY_REPO_INPUT)
    expect(md).toContain('# AGENTS.md — vercel/next.js')
    expect(md).not.toContain('## Repository Health & Constraints')
  })

  it('formats PR, Issue, and File AGENTS.md context cleanly', () => {
    const prMd = formatAgentContextMarkdown(PR_INPUT)
    expect(prMd).toContain('# PR Context — facebook/react #42: Improve scheduler batching')
    expect(prMd).toContain('State: Open')
    expect(prMd).toContain('`packages/react/src/queue.ts`')
    expect(prMd).toContain('[HIGH] **Timing change in legacy listeners:**')

    const issueMd = formatAgentContextMarkdown(ISSUE_INPUT)
    expect(issueMd).toContain('# Issue Context — fastapi/fastapi #99: Timeout on large uploads')
    expect(issueMd).toContain('1. [Confirmed] **Stream chunks directly:**')
    expect(issueMd).toContain('2. [Unconfirmed] **Raise proxy timeout:**')

    const fileMd = formatAgentContextMarkdown(FILE_INPUT)
    expect(fileMd).toContain('# File Context — pallets/flask: src/flask/app.py')
    expect(fileMd).toContain('`Flask.wsgi_app`')
    expect(fileMd).toContain('- **Relies on:** Werkzeug request helpers')
    expect(fileMd).toContain('- **Produces / Serves:** HTTP responses to web servers')
  })

  it('formats ultra-compact llms.txt without Mermaid fences or analogies and with fewer tokens', () => {
    for (const sample of [REPO_WITH_HEALTH_INPUT, PR_INPUT, ISSUE_INPUT, FILE_INPUT]) {
      const md = formatAgentContextMarkdown(sample)
      const llms = formatLlmsTxt(sample)

      expect(llms).not.toContain('```mermaid')
      expect(llms).not.toContain('Pocket Tour Guide')
      expect(llms).not.toContain('Hotel Front Desk')
      expect(estimateTokenCount(llms)).toBeLessThan(estimateTokenCount(md))
    }
  })

  it('estimates token counts accurately', () => {
    expect(estimateTokenCount('')).toBe(0)
    expect(estimateTokenCount('   \n\t  ')).toBe(0)
    expect(estimateTokenCount('abcd')).toBe(1)
    expect(estimateTokenCount('abcde')).toBe(2)
  })

  it('sanitizes filenames safely across all 4 kinds and both formats', () => {
    expect(
      buildExportFilename(
        {
          ...REPO_WITH_HEALTH_INPUT,
          repo: 'my/unsafe:repo name!!'
        },
        'agents_md'
      )
    ).toBe('my-unsafe-repo-name-AGENTS.md')
    expect(buildExportFilename(REPO_WITH_HEALTH_INPUT, 'llms_txt')).toBe('next.js-llms.txt')

    expect(buildExportFilename(PR_INPUT, 'agents_md')).toBe('react-pr-42-context.md')
    expect(buildExportFilename(PR_INPUT, 'llms_txt')).toBe('react-pr-42-llms.txt')

    expect(buildExportFilename(ISSUE_INPUT, 'agents_md')).toBe('fastapi-issue-99-context.md')
    expect(buildExportFilename(ISSUE_INPUT, 'llms_txt')).toBe('fastapi-issue-99-llms.txt')

    expect(
      buildExportFilename(
        {
          ...FILE_INPUT,
          result: { ...FILE_INPUT.result, file_name: 'dir/weird file?.ts' }
        },
        'agents_md'
      )
    ).toBe('dir-weird-file-.ts-context.md')
    expect(buildExportFilename(FILE_INPUT, 'llms_txt')).toBe('app.py-llms.txt')
  })
})
