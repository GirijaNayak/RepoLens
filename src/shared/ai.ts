export const Type = {
  OBJECT: 'OBJECT',
  STRING: 'STRING',
  ARRAY: 'ARRAY',
  INTEGER: 'INTEGER',
  BOOLEAN: 'BOOLEAN'
} as const

export interface Schema {
  type: string
  description?: string
  enum?: string[]
  items?: Schema
  properties?: Record<string, Schema>
  required?: string[]
}

export interface Content {
  role: 'user' | 'model'
  parts: { text: string }[]
}

export type GeminiTransport = (params: {
  apiKey: string
  model: string
  contents: string | Content[]
  systemInstruction?: string
  responseSchema?: Schema
  timeoutMs: number
}) => Promise<string>

import {
  FileAnalysisResultSchema,
  IssueAnalysisResultSchema,
  PROVIDER_CONFIGS,
  PullRequestAnalysisResultSchema,
  RepoAnalysisResultSchema,
  RepoAnalysisWithHealthSchema,
  type AIProvider,
  type AppSettings,
  type FileAnalysisResult,
  type IssueAnalysisResult,
  type PullRequestAnalysisResult,
  type RepoAnalysisResult,
  type RepoChatMessage
} from './types'
import type {
  FetchedFileContext,
  FetchedIssueContext,
  FetchedPullRequestContext,
  FetchedRepoContext
} from './github'

const ANALYSIS_TIMEOUT_MS = 45_000
const QA_TIMEOUT_MS = 30_000
const MAX_CHAT_CONTEXT_REPOS = 5
const MAX_QA_HISTORY_MESSAGES = 6
const GEMINI_FALLBACK_MODEL = 'gemini-3.8-flash'
const RETRY_BACKOFF_MS = [2000, 4000] as const

const OPENAI_COMPAT_BASE_URLS: Partial<Record<AIProvider, string>> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1'
}

interface RepoChatContext {
  treeSummary: string
  healthSummary: string
  analysisJson: string
}

const repoChatContexts = new Map<string, RepoChatContext>()

function buildRepoContextKey(owner: string, repo: string): string {
  return `repo:${owner.toLowerCase()}/${repo.toLowerCase()}`
}

function formatHealthChatSummary(
  analysis: RepoAnalysisResult | PullRequestAnalysisResult | IssueAnalysisResult | FileAnalysisResult
): string {
  if (!('repo_health' in analysis) || !analysis.repo_health) {
    return ''
  }
  const h = analysis.repo_health
  const flagsText =
    h.red_flags.length > 0
      ? h.red_flags.map((f) => `${f.title} (${f.severity}): ${f.explanation}`).join('; ')
      : 'None'
  return [
    `Verdict: ${h.verdict_badge} — ${h.verdict_one_liner}`,
    `Maintenance: ${h.maintenance.label} (${h.maintenance.status}) — ${h.maintenance.detail}`,
    `License: ${h.license.spdx} (${h.license.tier}) — ${h.license.plain_english}`,
    `Setup & Red Flags: ${h.setup_friction.label} — ${h.setup_friction.detail} | Red flags: ${flagsText}`
  ].join('\n')
}

export function saveRepoChatContext(
  owner: string,
  repo: string,
  treeSummary: string,
  analysis: RepoAnalysisResult | PullRequestAnalysisResult | IssueAnalysisResult | FileAnalysisResult,
  contextKey?: string
): void {
  const key = contextKey || buildRepoContextKey(owner, repo)
  repoChatContexts.delete(key)
  repoChatContexts.set(key, {
    treeSummary: treeSummary.trim() || '(Context details unavailable from cache)',
    healthSummary: formatHealthChatSummary(analysis),
    analysisJson: JSON.stringify(analysis)
  })

  while (repoChatContexts.size > MAX_CHAT_CONTEXT_REPOS) {
    const oldestKey = repoChatContexts.keys().next().value
    if (oldestKey === undefined) break
    repoChatContexts.delete(oldestKey)
  }
}

export function getRepoChatContext(
  owner: string,
  repo: string,
  contextKey?: string
): RepoChatContext | null {
  if (contextKey && repoChatContexts.has(contextKey)) {
    return repoChatContexts.get(contextKey) ?? null
  }
  return repoChatContexts.get(buildRepoContextKey(owner, repo)) ?? null
}

const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    project_name: { type: Type.STRING, description: 'Human-friendly project name' },
    one_liner: {
      type: Type.STRING,
      description: 'Max 20 words explaining what the project does in plain English with zero technical jargon'
    },
    everyday_analogy: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short catchy title for the real-world analogy' },
        explanation: {
          type: Type.STRING,
          description: '2-3 plain-English sentences comparing this project to an everyday real-world concept'
        }
      },
      required: ['title', 'explanation']
    },
    who_is_this_for: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 4 everyday personas who would benefit from this project'
    },
    key_capabilities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          plain_description: { type: Type.STRING }
        },
        required: ['title', 'plain_description']
      },
      description: '3 to 5 core capabilities described without jargon'
    },
    walkthrough_example: {
      type: Type.OBJECT,
      properties: {
        scenario: {
          type: Type.STRING,
          description: 'A concrete, story-driven real-world example of someone using this project'
        },
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              step_number: { type: Type.INTEGER },
              title: { type: Type.STRING },
              what_happens: { type: Type.STRING, description: 'Plain-English user action' },
              behind_the_scenes: { type: Type.STRING, description: 'Plain-English software action' },
              source_file: {
                type: Type.STRING,
                description: 'Exact relative file path from the provided repository tree, or empty string if conceptual'
              }
            },
            required: ['step_number', 'title', 'what_happens', 'behind_the_scenes', 'source_file']
          },
          description: '4 to 6 sequential steps walking through the scenario'
        },
        final_result: {
          type: Type.STRING,
          description: 'What the user ends up with at the end of the story'
        }
      },
      required: ['scenario', 'steps', 'final_result']
    },
    jargon_translator: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          plain_english: { type: Type.STRING }
        },
        required: ['term', 'plain_english']
      },
      description: '4 to 8 technical terms found in the repo translated into plain English'
    },
    mermaid_diagram: {
      type: Type.STRING,
      description:
        'A simple, valid Mermaid flowchart TD diagram using strictly alphanumeric node IDs (like A, B, Step1) and double-quoted labels (like A["User Opens App"] --> B["Reads File"]). Do not include markdown fences.'
    },
    repo_health: {
      type: Type.OBJECT,
      properties: {
        verdict_badge: {
          type: Type.STRING,
          enum: ['Recommended', 'Use With Caution', 'Reference Only', 'Archived']
        },
        verdict_one_liner: { type: Type.STRING, description: 'Max 18 words' },
        maintenance: {
          type: Type.OBJECT,
          properties: {
            status: {
              type: Type.STRING,
              enum: ['active', 'maintained', 'slowing', 'stale', 'archived']
            },
            label: { type: Type.STRING },
            detail: { type: Type.STRING }
          },
          required: ['status', 'label', 'detail']
        },
        license: {
          type: Type.OBJECT,
          properties: {
            spdx: { type: Type.STRING },
            tier: {
              type: Type.STRING,
              enum: ['permissive', 'copyleft', 'restrictive', 'none']
            },
            plain_english: { type: Type.STRING }
          },
          required: ['spdx', 'tier', 'plain_english']
        },
        setup_friction: {
          type: Type.OBJECT,
          properties: {
            level: { type: Type.STRING, enum: ['plug_and_play', 'moderate', 'heavy'] },
            label: { type: Type.STRING },
            detail: { type: Type.STRING }
          },
          required: ['level', 'label', 'detail']
        },
        maturity_signals: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        },
        red_flags: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              severity: { type: Type.STRING, enum: ['warning', 'caution'] },
              title: { type: Type.STRING },
              explanation: { type: Type.STRING }
            },
            required: ['severity', 'title', 'explanation']
          }
        }
      },
      required: [
        'verdict_badge',
        'verdict_one_liner',
        'maintenance',
        'license',
        'setup_friction',
        'maturity_signals',
        'red_flags'
      ]
    }
  },
  required: [
    'project_name',
    'one_liner',
    'everyday_analogy',
    'who_is_this_for',
    'key_capabilities',
    'walkthrough_example',
    'jargon_translator',
    'mermaid_diagram',
    'repo_health'
  ]
}

const STRICT_JSON_SCHEMA_PROMPT = `Return ONLY a valid JSON object matching this exact TypeScript structure (no markdown fences, no commentary):
{
  "project_name": string,
  "one_liner": string, // Max 20 words, ZERO technical jargon
  "everyday_analogy": {
    "title": string,
    "explanation": string // 2-3 plain-English sentences
  },
  "who_is_this_for": string[], // 3-4 personas
  "key_capabilities": [
    { "title": string, "plain_description": string }
  ], // 3-5 items
  "walkthrough_example": {
    "scenario": string,
    "steps": [
      {
        "step_number": number, // 1, 2, 3...
        "title": string,
        "what_happens": string,
        "behind_the_scenes": string,
        "source_file": string // Exact relative path from repo tree, or ""
      }
    ], // 4-6 steps
    "final_result": string
  },
  "jargon_translator": [
    { "term": string, "plain_english": string }
  ], // 4-8 terms
  "mermaid_diagram": string, // Raw Mermaid flowchart TD with alphanumeric node IDs and double-quoted labels, e.g. flowchart TD\\n  A["User"] --> B["App"]
  "repo_health": {
    "verdict_badge": "Recommended" | "Use With Caution" | "Reference Only" | "Archived",
    "verdict_one_liner": string, // Max 18 words
    "maintenance": {
      "status": "active" | "maintained" | "slowing" | "stale" | "archived",
      "label": string, // e.g. "Active (4d ago)" or "Archived"
      "detail": string // 1 concise sentence
    },
    "license": {
      "spdx": string, // Exact SPDX ID or "None"
      "tier": "permissive" | "copyleft" | "restrictive" | "none",
      "plain_english": string // 1 concise sentence
    },
    "setup_friction": {
      "level": "plug_and_play" | "moderate" | "heavy",
      "label": "Plug & Play" | "Moderate Setup" | "Heavy Setup",
      "detail": string // 1 concise sentence naming exact runtime/env requirements
    },
    "maturity_signals": string[], // 2-4 short factual pills
    "red_flags": [
      {
        "severity": "warning" | "caution",
        "title": string, // Short 3-6 word title
        "explanation": string // 1 concise sentence grounded in repo evidence
      }
    ] // 0-3 items, empty [] if no red flags exist
  }
}`

function buildCodeSectionWithinBudget(context: FetchedRepoContext, maxCodeChars: number): string {
  if (context.files.length === 0) {
    return '(No source file contents were available; rely on the repository metadata and directory structure.)'
  }

  const chunks: string[] = []
  let usedChars = 0

  for (const file of context.files) {
    if (usedChars >= maxCodeChars) break
    const header = `--- FILE: ${file.path} ---\n`
    const remaining = maxCodeChars - usedChars
    if (remaining <= header.length + 50) break

    const bodyBudget = remaining - header.length
    const body =
      file.content.length > bodyBudget
        ? `${file.content.slice(0, Math.max(0, bodyBudget - 20))}\n... [TRUNCATED]`
        : file.content
    const entry = `${header}${body}`
    chunks.push(entry)
    usedChars += entry.length
  }

  return chunks.join('\n\n')
}

function buildAnalysisPrompt(context: FetchedRepoContext, maxCodeChars: number): string {
  const { metadata, analysisMode, directoryTreeSummary } = context
  const filesSection = buildCodeSectionWithinBudget(context, maxCodeChars)
  const hs = metadata.healthSignals

  const modeNote =
    analysisMode === 'map_only'
      ? 'NOTE: This is a large repository analyzed in HIGH-LEVEL MAP mode (directory map up to 3 levels deep + README/root manifests only). Focus on the overall purpose and major building blocks.'
      : 'NOTE: Full key source files are provided below.'

  const healthSignalsBlock = `REPOSITORY HEALTH SIGNALS (GROUND TRUTH):
- activityStatus: ${hs.activityStatus}
- daysSinceLastPush: ${hs.daysSinceLastPush}
- pushedAt: ${hs.pushedAt || '(unknown)'}
- archived: ${hs.archived}
- isFork: ${hs.isFork}
- stars: ${hs.stars}
- forks: ${hs.forks}
- openIssuesCount: ${hs.openIssuesCount}
- licenseSpdx: ${hs.licenseSpdx ?? 'null'}
- licenseName: ${hs.licenseName ?? 'null'}
- licenseTier: ${hs.licenseTier}
- licenseDefaultPlainEnglish: ${hs.licenseDefaultPlainEnglish}
- hasTests: ${hs.hasTests}
- hasCi: ${hs.hasCi}
- hasDocker: ${hs.hasDocker}
- hasEnvExample: ${hs.hasEnvExample}
- hasLockfile: ${hs.hasLockfile}
- detectedManifests: ${hs.detectedManifests.length > 0 ? hs.detectedManifests.join(', ') : '(none)'}`

  return `You are RepoLens, an expert technical communicator who explains GitHub repositories to non-technical readers in warm, crystal-clear, zero-jargon English.

Analyze the following GitHub repository and return a JSON object strictly matching the requested schema.

Repository: ${metadata.owner}/${metadata.repo}
Default Branch: ${metadata.defaultBranch}
GitHub Description: ${metadata.description || '(none)'}
${modeNote}

${healthSignalsBlock}

Directory Structure (up to 3 levels deep):
${directoryTreeSummary || '(empty)'}

Repository Files:
${filesSection}

Strict Rules:
1. "one_liner": Maximum 20 words, ZERO technical jargon (no acronyms like API, CLI, SDK, ORM, JWT, etc.).
2. "everyday_analogy": A vivid, relatable real-world analogy in 2-3 sentences.
3. "who_is_this_for": 3 to 4 concrete personas.
4. "key_capabilities": 3 to 5 clear capabilities in plain language.
5. "walkthrough_example": Tell a concrete story with 4 to 6 sequential steps. For each step's "source_file", ONLY use an exact relative file path that appears in the Repository Files or Directory Structure above (for example "src/index.ts" or "README.md"). Never invent or guess a file path; if unsure, use "".
6. "jargon_translator": 4 to 8 technical terms relevant to this repo translated into friendly plain English.
7. "mermaid_diagram": Output ONLY raw Mermaid flowchart TD code (no \`\`\`mermaid fences). Use simple alphanumeric node IDs (e.g. A, B, C, D) and double-quoted labels with no nested quotes or parentheses issues, e.g.:
flowchart TD
    A["User enters repo link"] --> B["App fetches key files"]
    B --> C["AI writes plain guide"]
8. "repo_health":
   - "verdict_one_liner": Max 18 words.
   - "maintenance.status": MUST match the exact "activityStatus" ground truth (${hs.activityStatus}).
   - "license.spdx": MUST match "licenseSpdx" (${hs.licenseSpdx ?? 'None'}) — use "None" if licenseSpdx is null. "license.tier" MUST match "licenseTier" (${hs.licenseTier}). Do NOT invent a license if licenseSpdx is null.
   - "setup_friction": Base strictly on actual manifests, Dockerfile, .env.example, and README setup steps ("plug_and_play" = "Plug & Play", single install/run command with no external DB/infra; "moderate" = "Moderate Setup", requires env vars, API keys, or standard build step; "heavy" = "Heavy Setup", requires Docker multi-service stack, external database, or complex multi-step provisioning).
   - "maturity_signals": 2 to 4 concise factual pills derived from ground-truth signals (e.g. "Automated tests", "GitHub Actions CI", "Docker support", "Lockfile pinned", "1.2k stars").
   - "red_flags": 0 to 3 strictly evidence-backed concerns (e.g. archived repo, stale >12 months, missing license file, missing README/setup instructions, requires self-hosted infra/keys). Never fabricate unverified security CVEs. Return [] if there are no genuine concerns.`
}

function cleanMermaidCode(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}

export function extractJsonString(raw: string): string {
  const trimmed = raw.trim()
  const withoutFences = trimmed
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim()

  const firstBrace = withoutFences.indexOf('{')
  const lastBrace = withoutFences.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return withoutFences.slice(firstBrace, lastBrace + 1).trim()
  }

  return withoutFences
}

export function groundSourceFiles(
  result: RepoAnalysisResult,
  allTreePaths: Set<string>
): RepoAnalysisResult {
  return {
    ...result,
    mermaid_diagram: cleanMermaidCode(result.mermaid_diagram),
    walkthrough_example: {
      ...result.walkthrough_example,
      steps: result.walkthrough_example.steps.map((step) => {
        const candidate = step.source_file.trim().replace(/^\.?\//, '')
        const verifiedPath = allTreePaths.has(candidate) ? candidate : ''
        return {
          ...step,
          source_file: verifiedPath
        }
      })
    }
  }
}

export function groundPullRequestFiles(
  result: PullRequestAnalysisResult,
  changedFilePaths: Set<string>
): PullRequestAnalysisResult {
  return {
    ...result,
    what_changed: result.what_changed.map((group) => ({
      ...group,
      files: group.files
        .map((f) => f.trim().replace(/^\.?\//, ''))
        .filter((f) => f.length > 0 && changedFilePaths.has(f))
    }))
  }
}

const GEMINI_PR_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING, enum: ['pull_request'] },
    pr_number: { type: Type.INTEGER },
    title: { type: Type.STRING },
    state_label: { type: Type.STRING, enum: ['Open', 'Merged', 'Closed', 'Draft'] },
    one_liner: { type: Type.STRING },
    why_it_matters: { type: Type.STRING },
    what_changed: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          area: { type: Type.STRING },
          plain_summary: { type: Type.STRING },
          files: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ['area', 'plain_summary', 'files']
      }
    },
    risk_flags: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          severity: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
          title: { type: Type.STRING },
          explanation: { type: Type.STRING }
        },
        required: ['severity', 'title', 'explanation']
      }
    },
    verdict: { type: Type.STRING },
    jargon_translator: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          plain_english: { type: Type.STRING }
        },
        required: ['term', 'plain_english']
      }
    }
  },
  required: [
    'kind',
    'pr_number',
    'title',
    'state_label',
    'one_liner',
    'why_it_matters',
    'what_changed',
    'risk_flags',
    'verdict',
    'jargon_translator'
  ]
}

const PR_JSON_SCHEMA_PROMPT = `You MUST respond ONLY with a single valid JSON object (no markdown fences, no commentary) matching this exact TypeScript shape:
{
  "kind": "pull_request",
  "pr_number": number,
  "title": string,
  "state_label": "Open" | "Merged" | "Closed" | "Draft",
  "one_liner": string, // Max 22 words, plain English
  "why_it_matters": string, // 2-3 sentences on real-world impact
  "what_changed": [
    {
      "area": string,
      "plain_summary": string,
      "files": string[] // Exact file paths from the PR changed files list
    }
  ], // 2-5 items
  "risk_flags": [
    {
      "severity": "low" | "medium" | "high",
      "title": string,
      "explanation": string
    }
  ], // 0-4 items (empty [] if cleanly low-risk)
  "verdict": string, // Short plain-English takeaway
  "jargon_translator": [
    { "term": string, "plain_english": string }
  ]
}`

const GEMINI_ISSUE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING, enum: ['issue'] },
    issue_number: { type: Type.INTEGER },
    title: { type: Type.STRING },
    resolution_status: {
      type: Type.STRING,
      enum: ['open_unresolved', 'workaround_found', 'resolved', 'needs_info', 'stalled']
    },
    core_problem: { type: Type.STRING },
    workarounds_or_solutions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          plain_steps: { type: Type.STRING },
          confirmed_working: { type: Type.BOOLEAN }
        },
        required: ['title', 'plain_steps', 'confirmed_working']
      }
    },
    key_perspectives: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          viewpoint: { type: Type.STRING },
          summary: { type: Type.STRING }
        },
        required: ['viewpoint', 'summary']
      }
    },
    current_status_summary: { type: Type.STRING },
    jargon_translator: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          plain_english: { type: Type.STRING }
        },
        required: ['term', 'plain_english']
      }
    }
  },
  required: [
    'kind',
    'issue_number',
    'title',
    'resolution_status',
    'core_problem',
    'workarounds_or_solutions',
    'key_perspectives',
    'current_status_summary',
    'jargon_translator'
  ]
}

const ISSUE_JSON_SCHEMA_PROMPT = `You MUST respond ONLY with a single valid JSON object (no markdown fences, no commentary) matching this exact TypeScript shape:
{
  "kind": "issue",
  "issue_number": number,
  "title": string,
  "resolution_status": "open_unresolved" | "workaround_found" | "resolved" | "needs_info" | "stalled",
  "core_problem": string, // 2-3 sentences explaining the issue in plain English
  "workarounds_or_solutions": [
    {
      "title": string,
      "plain_steps": string,
      "confirmed_working": boolean
    }
  ], // 0-4 items
  "key_perspectives": [
    {
      "viewpoint": string,
      "summary": string
    }
  ], // 1-4 items summarizing the debate/discussion
  "current_status_summary": string,
  "jargon_translator": [
    { "term": string, "plain_english": string }
  ]
}`

const GEMINI_FILE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING, enum: ['file'] },
    file_name: { type: Type.STRING },
    file_path: { type: Type.STRING },
    one_liner: { type: Type.STRING },
    everyday_analogy: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        explanation: { type: Type.STRING }
      },
      required: ['title', 'explanation']
    },
    how_it_fits_in_project: { type: Type.STRING },
    key_parts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          plain_explanation: { type: Type.STRING }
        },
        required: ['name', 'plain_explanation']
      }
    },
    connections: {
      type: Type.OBJECT,
      properties: {
        relies_on: { type: Type.ARRAY, items: { type: Type.STRING } },
        produces_or_serves: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: ['relies_on', 'produces_or_serves']
    },
    jargon_translator: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          plain_english: { type: Type.STRING }
        },
        required: ['term', 'plain_english']
      }
    }
  },
  required: [
    'kind',
    'file_name',
    'file_path',
    'one_liner',
    'everyday_analogy',
    'how_it_fits_in_project',
    'key_parts',
    'connections',
    'jargon_translator'
  ]
}

const FILE_JSON_SCHEMA_PROMPT = `You MUST respond ONLY with a single valid JSON object (no markdown fences, no commentary) matching this exact TypeScript shape:
{
  "kind": "file",
  "file_name": string,
  "file_path": string,
  "one_liner": string, // Max 20 words, zero jargon
  "everyday_analogy": {
    "title": string,
    "explanation": string
  },
  "how_it_fits_in_project": string, // 2-3 sentences connecting this file to the wider repo
  "key_parts": [
    { "name": string, "plain_explanation": string }
  ], // 3-6 items
  "connections": {
    "relies_on": string[],
    "produces_or_serves": string[]
  },
  "jargon_translator": [
    { "term": string, "plain_english": string }
  ]
}`

function buildPullRequestPrompt(ctx: FetchedPullRequestContext): string {
  const stateLabel = ctx.draft
    ? 'Draft'
    : ctx.merged
      ? 'Merged'
      : ctx.state === 'closed'
        ? 'Closed'
        : 'Open'

  const fileList = Array.from(ctx.allChangedFilePaths)
  const diffsText =
    ctx.files.length === 0
      ? '(No non-excluded code diffs available; rely on the PR metadata and file list.)'
      : ctx.files
          .map(
            (f) =>
              `--- FILE: ${f.filename} (${f.status}, +${f.additions}/-${f.deletions}) ---\n${f.patch || '(No text patch available)'}`
          )
          .join('\n\n')

  return `You are RepoLens, an expert technical communicator who explains GitHub Pull Requests to non-technical readers in crisp, zero-jargon plain English.

Analyze this Pull Request and return a JSON object strictly matching the requested schema.

Repository: ${ctx.owner}/${ctx.repo}
PR #${ctx.prNumber}: ${ctx.title}
Status: ${stateLabel} (Author: @${ctx.author}, ${ctx.headRef} -> ${ctx.baseRef}, +${ctx.additions}/-${ctx.deletions} across ${ctx.changedFilesCount} files)
Note: Set "kind" to "pull_request", "pr_number" to ${ctx.prNumber}, and "state_label" to "${stateLabel}".

PR Description:
${ctx.body || '(none)'}

Changed Files List:
${fileList.join('\n') || '(none)'}

Code Diffs:
${diffsText}

Strict Rules:
1. "one_liner": Max 22 words explaining what this PR accomplishes in plain English.
2. "what_changed": 2 to 5 logical groups. For "files", ONLY list exact paths from Changed Files List above.
3. "risk_flags": Highlight breaking changes, security/auth touchpoints, database migrations, or missing safeguards—or return [] if low-risk.
4. "jargon_translator": 2 to 6 terms from this PR translated into plain English.`
}

function buildIssuePrompt(ctx: FetchedIssueContext): string {
  return `You are RepoLens, an expert technical communicator who summarizes GitHub Issue threads for non-technical readers in crisp, plain English.

Analyze this GitHub Issue thread and return a JSON object strictly matching the requested schema.

Repository: ${ctx.owner}/${ctx.repo}
Issue #${ctx.issueNumber}: ${ctx.title}
GitHub State: ${ctx.state}${ctx.stateReason ? ` (${ctx.stateReason})` : ''}
Labels: ${ctx.labels.join(', ') || '(none)'}
Total Comments: ${ctx.commentCount}
Note: Set "kind" to "issue" and "issue_number" to ${ctx.issueNumber}.

Thread Content:
${ctx.formattedThread}

Strict Rules:
1. "resolution_status": Pick the most accurate status based on the discussion ('resolved' if fixed/closed cleanly, 'workaround_found' if still open or users posted a working fix, 'needs_info' if waiting on details, 'stalled' if inactive/blocked, else 'open_unresolved').
2. "workarounds_or_solutions": Up to 4 concrete workarounds or fixes mentioned in the thread (empty [] if none). Mark "confirmed_working": true only if replies confirmed it works.
3. "key_perspectives": 1 to 4 concise summaries of the distinct viewpoints or findings in the thread.
4. "jargon_translator": 2 to 6 terms from this issue translated into plain English.`
}

function buildFilePrompt(ctx: FetchedFileContext): string {
  return `You are RepoLens, an expert technical communicator who explains individual code files to non-technical readers in warm, clear, zero-jargon English.

Analyze this code file and return a JSON object strictly matching the requested schema.

Repository: ${ctx.owner}/${ctx.repo}
Branch / Ref: ${ctx.resolvedRef}
File Name: ${ctx.fileName}
File Path: ${ctx.filePath}
Note: Set "kind" to "file", "file_name" to "${ctx.fileName}", and "file_path" to "${ctx.filePath}".

Wider Project README Excerpt (for context on how this file fits in):
${ctx.readmeExcerpt || '(README not available)'}

File Contents:
${ctx.content}

Strict Rules:
1. "one_liner": Max 20 words, ZERO technical jargon.
2. "everyday_analogy": Vivid 2-3 sentence real-world analogy for what this file does.
3. "how_it_fits_in_project": 2-3 plain-English sentences connecting this file's job to the rest of the project.
4. "key_parts": 3 to 6 key functions, components, or sections in plain English.
5. "connections": Plain-English descriptions of what this file relies on and what uses its output.
6. "jargon_translator": 2 to 6 terms used in this file translated into plain English.`
}

export class AIProviderError extends Error {
  status?: number
  code?: string

  constructor(message: string, options?: { status?: number; code?: string }) {
    super(message)
    this.status = options?.status
    this.code = options?.code
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getErrorRawText(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function classifyAIError(
  err: unknown
): 'INVALID_BASE_URL' | 'UNAVAILABLE' | 'RATE_LIMIT' | 'AUTH' | 'TIMEOUT' | 'NETWORK' | 'OTHER' {
  const obj = err as { status?: number; code?: string } | null | undefined
  if (obj?.code === 'INVALID_BASE_URL') return 'INVALID_BASE_URL'

  const status = obj?.status
  const raw = getErrorRawText(err)
  const upper = raw.toUpperCase()

  if (
    status === 503 ||
    status === 529 ||
    upper.includes('"CODE":503') ||
    /\b503\b/.test(upper) ||
    /\b529\b/.test(upper) ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED')
  ) {
    return 'UNAVAILABLE'
  }
  if (
    status === 429 ||
    upper.includes('"CODE":429') ||
    /\b429\b/.test(upper) ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('RATE_LIMIT') ||
    upper.includes('RATE LIMIT') ||
    upper.includes('INSUFFICIENT_QUOTA')
  ) {
    return 'RATE_LIMIT'
  }
  if (
    status === 401 ||
    status === 403 ||
    /\b401\b/.test(upper) ||
    /\b403\b/.test(upper) ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('INVALID_API_KEY') ||
    upper.includes('AUTHENTICATION_ERROR') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('INCORRECT API KEY')
  ) {
    return 'AUTH'
  }
  if (upper.includes('ABORT') || upper.includes('TIMEOUT') || upper.includes('TIMED OUT')) {
    return 'TIMEOUT'
  }
  if (upper.includes('ECONNREFUSED') || upper.includes('FETCH FAILED') || upper.includes('FAILED TO FETCH')) {
    return 'NETWORK'
  }
  return 'OTHER'
}

export function formatAIErrorMessage(err: unknown, provider: AIProvider = 'gemini'): string {
  const providerName = PROVIDER_CONFIGS[provider].shortLabel
  const kind = classifyAIError(err)

  if (kind === 'INVALID_BASE_URL') {
    return 'Invalid Custom Base URL. Enter a full http:// or https:// endpoint URL in Settings.'
  }
  if (kind === 'UNAVAILABLE') {
    return `${providerName} is temporarily experiencing high demand. Please click Retry in a few seconds.`
  }
  if (kind === 'RATE_LIMIT') {
    return `${providerName} rate limit reached. Please wait a minute and try again.`
  }
  if (kind === 'AUTH') {
    return `Your ${providerName} API key appears invalid. Please check it in Settings.`
  }
  if (kind === 'TIMEOUT') {
    return `${providerName} took too long to respond. Please click Retry to try again.`
  }
  if (kind === 'NETWORK') {
    return provider === 'custom'
      ? 'Could not connect to your Custom Base URL. Verify the server is running and the URL is correct.'
      : `Could not reach ${providerName}. Check your internet connection and try again.`
  }

  const raw = getErrorRawText(err).trim()
  if (!raw || raw.startsWith('{') || raw.includes('"error"')) {
    return `${providerName} could not complete this request right now. Please click Retry to try again.`
  }
  return raw
}

export async function executeWithBackoff<T>(
  provider: AIProvider,
  primaryModel: string,
  fn: (modelName: string) => Promise<T>,
  sleepFn: (ms: number) => Promise<void> = sleep
): Promise<T> {
  let lastErr: unknown = null

  for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
    try {
      return await fn(primaryModel)
    } catch (err) {
      lastErr = err
      const kind = classifyAIError(err)
      const isTransient = kind === 'UNAVAILABLE' || kind === 'RATE_LIMIT'
      if (!isTransient) {
        throw new Error(formatAIErrorMessage(err, provider))
      }
      if (attempt < RETRY_BACKOFF_MS.length) {
        await sleepFn(RETRY_BACKOFF_MS[attempt])
      }
    }
  }

  if (
    provider === 'gemini' &&
    classifyAIError(lastErr) === 'UNAVAILABLE' &&
    primaryModel === PROVIDER_CONFIGS.gemini.defaultModel
  ) {
    try {
      return await fn(GEMINI_FALLBACK_MODEL)
    } catch (fallbackErr) {
      lastErr = fallbackErr
    }
  }

  throw new Error(formatAIErrorMessage(lastErr, provider))
}

function resolveModel(settings: AppSettings): string {
  const trimmed = settings.aiModel?.trim()
  return trimmed || PROVIDER_CONFIGS[settings.aiProvider].defaultModel
}

function resolveOpenAICompatBaseUrl(settings: AppSettings): string {
  if (settings.aiProvider !== 'custom') {
    return OPENAI_COMPAT_BASE_URLS[settings.aiProvider] ?? 'https://api.openai.com/v1'
  }
  const raw = settings.aiCustomBaseUrl?.trim() ?? ''
  if (!raw) {
    throw new AIProviderError('Missing Custom Base URL', { code: 'INVALID_BASE_URL' })
  }
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AIProviderError('Invalid protocol', { code: 'INVALID_BASE_URL' })
    }
    return raw.replace(/\/+$/, '')
  } catch {
    throw new AIProviderError('Invalid Custom Base URL', { code: 'INVALID_BASE_URL' })
  }
}

async function callOpenAICompatible(params: {
  baseUrl: string
  apiKey: string
  provider: AIProvider
  model: string
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[]
  jsonMode: boolean
  timeoutMs: number
}): Promise<string> {
  const endpoint = params.baseUrl.endsWith('/chat/completions')
    ? params.baseUrl
    : `${params.baseUrl}/chat/completions`

  const sendOnce = async (useResponseFormat: boolean): Promise<Response> => {
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      controller.abort(new Error(`Request timed out after ${params.timeoutMs / 1000}s`))
    }, params.timeoutMs)

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    }
    if (params.apiKey.trim()) {
      headers.Authorization = `Bearer ${params.apiKey.trim()}`
    }
    if (params.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://github.com/repolens'
      headers['X-Title'] = 'RepoLens'
    }

    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages
    }
    if (useResponseFormat) {
      body.response_format = { type: 'json_object' }
    }

    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      })
    } finally {
      clearTimeout(timeout)
    }
  }

  let res = await sendOnce(params.jsonMode)

  // For custom OpenAI-compatible endpoints that reject response_format, retry once without it
  if (
    params.provider === 'custom' &&
    params.jsonMode &&
    (res.status === 400 || res.status === 422)
  ) {
    res = await sendOnce(false)
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '')
    throw new AIProviderError(errBody || `HTTP ${res.status}`, { status: res.status })
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string | null } }[]
  }
  const text = data.choices?.[0]?.message?.content?.trim()
  if (!text) {
    throw new Error('Model returned an empty response.')
  }
  return text
}

async function callAnthropic(params: {
  apiKey: string
  model: string
  system: string
  messages: { role: 'user' | 'assistant'; content: string }[]
  timeoutMs: number
}): Promise<string> {
  const controller = new AbortController()
  const timeout = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${params.timeoutMs / 1000}s`))
  }, params.timeoutMs)

  try {
    const isBrowserContext = typeof window !== 'undefined'
    const headers: Record<string, string> = {
      'x-api-key': params.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    }
    if (isBrowserContext) {
      headers['anthropic-dangerous-direct-browser-access'] = 'true'
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: params.model,
        max_tokens: 4096,
        system: params.system,
        messages: params.messages
      }),
      signal: controller.signal
    })

    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      throw new AIProviderError(errBody || `HTTP ${res.status}`, { status: res.status })
    }

    const data = (await res.json()) as {
      content?: { type?: string; text?: string }[]
    }
    const text = (data.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('')
      .trim()

    if (!text) {
      throw new Error('Anthropic returned an empty response.')
    }
    return text
  } finally {
    clearTimeout(timeout)
  }
}

export async function callGeminiRest(params: {
  apiKey: string
  model: string
  contents: string | Content[]
  systemInstruction?: string
  responseSchema?: Schema
  timeoutMs: number
}): Promise<string> {
  const controller = new AbortController()
  const timeout = setTimeout(() => {
    controller.abort(
      new Error(`Gemini request timed out after ${Math.round(params.timeoutMs / 1000)} seconds`)
    )
  }, params.timeoutMs)

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`
  const contentsPayload =
    typeof params.contents === 'string'
      ? [{ role: 'user', parts: [{ text: params.contents }] }]
      : params.contents

  const body: Record<string, unknown> = {
    contents: contentsPayload
  }

  if (params.systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: params.systemInstruction }]
    }
  }

  if (params.responseSchema) {
    body.generationConfig = {
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema
    }
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey.trim()
      },
      body: JSON.stringify(body),
      signal: controller.signal
    })

    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      throw new AIProviderError(errBody || `HTTP ${res.status}`, { status: res.status })
    }

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('')
      .trim()

    if (!text) {
      throw new Error('Gemini returned an empty response')
    }
    return text
  } finally {
    clearTimeout(timeout)
  }
}

async function generateStructuredRaw(
  settings: AppSettings,
  prompt: string,
  geminiSchema: Schema,
  systemSchemaPrompt: string,
  geminiTransport: GeminiTransport = callGeminiRest
): Promise<string> {
  const provider = settings.aiProvider
  const primaryModel = resolveModel(settings)

  if (provider === 'gemini') {
    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      return geminiTransport({
        apiKey: settings.aiApiKey,
        model: activeModel,
        contents: prompt,
        responseSchema: geminiSchema,
        timeoutMs: ANALYSIS_TIMEOUT_MS
      })
    })
  }

  if (provider === 'anthropic') {
    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      return callAnthropic({
        apiKey: settings.aiApiKey,
        model: activeModel,
        system: systemSchemaPrompt,
        messages: [{ role: 'user', content: prompt }],
        timeoutMs: ANALYSIS_TIMEOUT_MS
      })
    })
  }

  const baseUrl = resolveOpenAICompatBaseUrl(settings)
  return executeWithBackoff(provider, primaryModel, async (activeModel) => {
    return callOpenAICompatible({
      baseUrl,
      apiKey: settings.aiApiKey,
      provider,
      model: activeModel,
      messages: [
        { role: 'system', content: systemSchemaPrompt },
        { role: 'user', content: prompt }
      ],
      jsonMode: true,
      timeoutMs: ANALYSIS_TIMEOUT_MS
    })
  })
}

async function runStructuredAnalysis<T>(params: {
  settings: AppSettings
  prompt: string
  geminiSchema: Schema
  systemSchemaPrompt: string
  geminiTransport?: GeminiTransport
  parse: (raw: unknown) => { success: true; data: T } | { success: false; error: string }
}): Promise<T> {
  let lastError: unknown = null

  // Try once, and retry once if JSON extraction / Zod validation fails
  for (let attempt = 0; attempt < 2; attempt++) {
    const rawText = await generateStructuredRaw(
      params.settings,
      params.prompt,
      params.geminiSchema,
      params.systemSchemaPrompt,
      params.geminiTransport
    )

    try {
      const jsonText = extractJsonString(rawText)
      const parsedJson: unknown = JSON.parse(jsonText)
      const validated = params.parse(parsedJson)
      if (validated.success) {
        return validated.data
      }
      lastError = new Error(`Schema validation failed: ${validated.error}`)
    } catch (err) {
      lastError = err
    }
  }

  throw new Error(formatAIErrorMessage(lastError, params.settings.aiProvider))
}

export async function analyzeRepoWithAI(
  settings: AppSettings,
  context: FetchedRepoContext,
  geminiTransport?: GeminiTransport
): Promise<RepoAnalysisResult> {
  const maxCodeChars = PROVIDER_CONFIGS[settings.aiProvider].maxCodeChars
  const prompt = buildAnalysisPrompt(context, maxCodeChars)

  const parsed = await runStructuredAnalysis({
    settings,
    prompt,
    geminiSchema: GEMINI_RESPONSE_SCHEMA,
    systemSchemaPrompt: STRICT_JSON_SCHEMA_PROMPT,
    geminiTransport,
    parse: (raw) => {
      const res = RepoAnalysisWithHealthSchema.safeParse(raw)
      return res.success
        ? { success: true, data: res.data }
        : { success: false, error: res.error.issues[0]?.message ?? 'Invalid output' }
    }
  })

  return groundSourceFiles(parsed, context.allTreePaths)
}

export async function analyzePullRequestWithAI(
  settings: AppSettings,
  context: FetchedPullRequestContext,
  geminiTransport?: GeminiTransport
): Promise<PullRequestAnalysisResult> {
  const prompt = buildPullRequestPrompt(context)

  const parsed = await runStructuredAnalysis({
    settings,
    prompt,
    geminiSchema: GEMINI_PR_SCHEMA,
    systemSchemaPrompt: PR_JSON_SCHEMA_PROMPT,
    geminiTransport,
    parse: (raw) => {
      const res = PullRequestAnalysisResultSchema.safeParse(raw)
      return res.success
        ? { success: true, data: res.data }
        : { success: false, error: res.error.issues[0]?.message ?? 'Invalid PR analysis output' }
    }
  })

  return groundPullRequestFiles(parsed, context.allChangedFilePaths)
}

export async function analyzeIssueWithAI(
  settings: AppSettings,
  context: FetchedIssueContext,
  geminiTransport?: GeminiTransport
): Promise<IssueAnalysisResult> {
  const prompt = buildIssuePrompt(context)

  return runStructuredAnalysis({
    settings,
    prompt,
    geminiSchema: GEMINI_ISSUE_SCHEMA,
    systemSchemaPrompt: ISSUE_JSON_SCHEMA_PROMPT,
    geminiTransport,
    parse: (raw) => {
      const res = IssueAnalysisResultSchema.safeParse(raw)
      return res.success
        ? { success: true, data: res.data }
        : { success: false, error: res.error.issues[0]?.message ?? 'Invalid issue output' }
    }
  })
}

export async function analyzeFileWithAI(
  settings: AppSettings,
  context: FetchedFileContext,
  geminiTransport?: GeminiTransport
): Promise<FileAnalysisResult> {
  const prompt = buildFilePrompt(context)

  return runStructuredAnalysis({
    settings,
    prompt,
    geminiSchema: GEMINI_FILE_SCHEMA,
    systemSchemaPrompt: FILE_JSON_SCHEMA_PROMPT,
    geminiTransport,
    parse: (raw) => {
      const res = FileAnalysisResultSchema.safeParse(raw)
      return res.success
        ? { success: true, data: res.data }
        : { success: false, error: res.error.issues[0]?.message ?? 'Invalid file output' }
    }
  })
}

export function buildQaContents(history: RepoChatMessage[], question: string): Content[] {
  const recentHistory = history.slice(-MAX_QA_HISTORY_MESSAGES)
  const contents: Content[] = []

  for (const msg of recentHistory) {
    const text = msg.text.trim()
    if (!text) continue
    contents.push({
      role: msg.role,
      parts: [{ text }]
    })
  }

  while (contents.length > 0 && contents[contents.length - 1]?.role === 'user') {
    contents.pop()
  }

  contents.push({
    role: 'user',
    parts: [{ text: question.trim() }]
  })

  return contents
}

function buildNormalizedChatMessages(
  history: RepoChatMessage[],
  question: string
): { role: 'user' | 'assistant'; content: string }[] {
  return buildQaContents(history, question).map((item) => ({
    role: item.role === 'model' ? 'assistant' : 'user',
    content: item.parts?.[0]?.text ?? ''
  }))
}

export async function askRepoQuestionWithAI(
  settings: AppSettings,
  params: {
    owner: string
    repo: string
    contextKey?: string
    question: string
    history: RepoChatMessage[]
  },
  geminiTransport: GeminiTransport = callGeminiRest
): Promise<string> {
  const ctx = getRepoChatContext(params.owner, params.repo, params.contextKey)
  if (!ctx) {
    throw new Error(
      'Repository context is no longer loaded in memory. Please re-open or analyze this page first.'
    )
  }

  const healthBlock = ctx.healthSummary
    ? `\nRepo Health Summary:\n${ctx.healthSummary}\n`
    : ''

  const systemInstruction = `You are RepoLens, a friendly guide helping a non-technical reader understand a GitHub page (repository, pull request, issue, or code file). Answer in 2 to 4 concise, plain-English sentences with zero technical jargon. Base your answer strictly on the loaded context and analysis below; if something is not shown there, clearly say so without guessing.

Loaded Repository: ${params.owner}/${params.repo}
Context Key: ${params.contextKey ?? `repo:${params.owner}/${params.repo}`}
${healthBlock}
Context Details / Structure:
${ctx.treeSummary}

Plain-English Analysis JSON:
${ctx.analysisJson}`

  const provider = settings.aiProvider
  const primaryModel = resolveModel(settings)

  if (provider === 'gemini') {
    const contents = buildQaContents(params.history, params.question)

    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      return geminiTransport({
        apiKey: settings.aiApiKey,
        model: activeModel,
        contents,
        systemInstruction,
        timeoutMs: QA_TIMEOUT_MS
      })
    })
  }

  const chatMessages = buildNormalizedChatMessages(params.history, params.question)

  if (provider === 'anthropic') {
    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      return callAnthropic({
        apiKey: settings.aiApiKey,
        model: activeModel,
        system: systemInstruction,
        messages: chatMessages,
        timeoutMs: QA_TIMEOUT_MS
      })
    })
  }

  const baseUrl = resolveOpenAICompatBaseUrl(settings)
  return executeWithBackoff(provider, primaryModel, async (activeModel) => {
    return callOpenAICompatible({
      baseUrl,
      apiKey: settings.aiApiKey,
      provider,
      model: activeModel,
      messages: [{ role: 'system', content: systemInstruction }, ...chatMessages],
      jsonMode: false,
      timeoutMs: QA_TIMEOUT_MS
    })
  })
}
