import { GoogleGenAI, Type, type Content, type Schema } from '@google/genai'
import {
  DEFAULT_GEMINI_MODEL,
  RepoAnalysisResultSchema,
  type RepoAnalysisResult,
  type RepoChatMessage
} from '../shared/types'
import type { FetchedRepoContext } from './github'

const GEMINI_TIMEOUT_MS = 45_000
const GEMINI_QA_TIMEOUT_MS = 30_000
const MAX_CHAT_CONTEXT_REPOS = 5
const MAX_QA_HISTORY_MESSAGES = 6
const FALLBACK_GEMINI_MODEL = 'gemini-3.8-flash'
const RETRY_BACKOFF_MS = [2000, 4000] as const

interface RepoChatContext {
  treeSummary: string
  analysisJson: string
}

const repoChatContexts = new Map<string, RepoChatContext>()

function buildRepoContextKey(owner: string, repo: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}`
}

export function saveRepoChatContext(
  owner: string,
  repo: string,
  treeSummary: string,
  analysis: RepoAnalysisResult
): void {
  const key = buildRepoContextKey(owner, repo)
  // Refresh insertion order so eviction always drops the least-recently-loaded repo
  repoChatContexts.delete(key)
  repoChatContexts.set(key, {
    treeSummary: treeSummary.trim() || '(Directory map unavailable from cache)',
    analysisJson: JSON.stringify(analysis)
  })

  while (repoChatContexts.size > MAX_CHAT_CONTEXT_REPOS) {
    const oldestKey = repoChatContexts.keys().next().value
    if (oldestKey === undefined) break
    repoChatContexts.delete(oldestKey)
  }
}

export function getRepoChatContext(owner: string, repo: string): RepoChatContext | null {
  return repoChatContexts.get(buildRepoContextKey(owner, repo)) ?? null
}

const RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    project_name: {
      type: Type.STRING,
      description: 'Human-friendly project name'
    },
    one_liner: {
      type: Type.STRING,
      description: 'Max 20 words explaining what the project does in plain English with zero technical jargon'
    },
    everyday_analogy: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short catchy title for the real-world analogy'
        },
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
              what_happens: {
                type: Type.STRING,
                description: 'Plain-English user action'
              },
              behind_the_scenes: {
                type: Type.STRING,
                description: 'Plain-English software action'
              },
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
    'mermaid_diagram'
  ]
}

function buildPrompt(context: FetchedRepoContext): string {
  const { metadata, analysisMode, directoryTreeSummary, files } = context

  const filesSection =
    files.length > 0
      ? files
          .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
          .join('\n\n')
      : '(No source file contents were available; rely on the repository metadata and directory structure.)'

  const modeNote =
    analysisMode === 'map_only'
      ? 'NOTE: This is a large repository analyzed in HIGH-LEVEL MAP mode (directory map up to 3 levels deep + README/root manifests only). Focus on the overall purpose and major building blocks.'
      : 'NOTE: Full key source files are provided below.'

  return `You are RepoLens, an expert technical communicator who explains GitHub repositories to non-technical readers in warm, crystal-clear, zero-jargon English.

Analyze the following GitHub repository and return a JSON object strictly matching the requested schema.

Repository: ${metadata.owner}/${metadata.repo}
Default Branch: ${metadata.defaultBranch}
GitHub Description: ${metadata.description || '(none)'}
${modeNote}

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
    B --> C["AI writes plain guide"]`
}

function cleanMermaidCode(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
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

function resolveModel(model?: string): string {
  const trimmed = model?.trim()
  return trimmed ? trimmed : DEFAULT_GEMINI_MODEL
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getErrorRawText(err: unknown): string {
  if (err instanceof Error) {
    return err.message
  }
  if (typeof err === 'string') {
    return err
  }
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function classifyGeminiError(
  err: unknown
): 'UNAVAILABLE' | 'RATE_LIMIT' | 'AUTH' | 'TIMEOUT' | 'OTHER' {
  const obj = err as { status?: number; code?: number } | null | undefined
  const status = obj?.status ?? obj?.code
  const raw = getErrorRawText(err)
  const upper = raw.toUpperCase()

  if (status === 503 || upper.includes('"CODE":503') || /\b503\b/.test(upper) || upper.includes('UNAVAILABLE')) {
    return 'UNAVAILABLE'
  }
  if (
    status === 429 ||
    upper.includes('"CODE":429') ||
    /\b429\b/.test(upper) ||
    upper.includes('RESOURCE_EXHAUSTED')
  ) {
    return 'RATE_LIMIT'
  }
  if (
    status === 401 ||
    status === 403 ||
    /\b401\b/.test(upper) ||
    /\b403\b/.test(upper) ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API KEY')
  ) {
    return 'AUTH'
  }
  if (upper.includes('ABORT') || upper.includes('TIMEOUT') || upper.includes('TIMED OUT')) {
    return 'TIMEOUT'
  }
  return 'OTHER'
}

export function formatGeminiErrorMessage(err: unknown): string {
  const kind = classifyGeminiError(err)
  if (kind === 'UNAVAILABLE') {
    return 'Gemini is temporarily experiencing high demand. Please click Retry in a few seconds.'
  }
  if (kind === 'RATE_LIMIT') {
    return 'Gemini rate limit reached. Please wait a minute and try again.'
  }
  if (kind === 'AUTH') {
    return 'Your Gemini API key appears invalid. Please check it in Settings.'
  }
  if (kind === 'TIMEOUT') {
    return 'Gemini took too long to respond. Please click Retry to try again.'
  }

  const raw = getErrorRawText(err).trim()
  // Never expose raw JSON error payloads to the renderer
  if (!raw || raw.startsWith('{') || raw.includes('"error"')) {
    return 'Gemini could not complete this request right now. Please click Retry to try again.'
  }
  return raw
}

export async function executeWithGeminiBackoff<T>(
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
      const kind = classifyGeminiError(err)
      const isTransient = kind === 'UNAVAILABLE' || kind === 'RATE_LIMIT'
      if (!isTransient) {
        throw new Error(formatGeminiErrorMessage(err))
      }
      if (attempt < RETRY_BACKOFF_MS.length) {
        await sleepFn(RETRY_BACKOFF_MS[attempt])
      }
    }
  }

  if (
    classifyGeminiError(lastErr) === 'UNAVAILABLE' &&
    primaryModel === DEFAULT_GEMINI_MODEL
  ) {
    try {
      return await fn(FALLBACK_GEMINI_MODEL)
    } catch (fallbackErr) {
      lastErr = fallbackErr
    }
  }

  throw new Error(formatGeminiErrorMessage(lastErr))
}

async function callGeminiOnce(
  apiKey: string,
  prompt: string,
  model?: string
): Promise<string> {
  const ai = new GoogleGenAI({ apiKey })
  const primaryModel = resolveModel(model)

  return executeWithGeminiBackoff(primaryModel, async (activeModel) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      controller.abort(new Error('Gemini request timed out after 45 seconds'))
    }, GEMINI_TIMEOUT_MS)

    try {
      const response = await ai.models.generateContent({
        model: activeModel,
        contents: prompt,
        config: {
          abortSignal: controller.signal,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA
        }
      })

      const text = response.text?.trim()
      if (!text) {
        throw new Error('Gemini returned an empty response')
      }
      return text
    } finally {
      clearTimeout(timeout)
    }
  })
}

export async function analyzeRepoWithGemini(
  apiKey: string,
  context: FetchedRepoContext,
  model?: string
): Promise<RepoAnalysisResult> {
  const prompt = buildPrompt(context)
  let lastError: unknown = null

  // Try once, and retry once if JSON parsing / Zod validation fails
  for (let attempt = 0; attempt < 2; attempt++) {
    const rawJsonText = await callGeminiOnce(apiKey, prompt, model)

    try {
      const parsedJson: unknown = JSON.parse(rawJsonText)
      const validated = RepoAnalysisResultSchema.safeParse(parsedJson)
      if (validated.success) {
        return groundSourceFiles(validated.data, context.allTreePaths)
      }
      lastError = new Error(
        `Schema validation failed: ${validated.error.issues[0]?.message ?? 'Invalid output'}`
      )
    } catch (err) {
      lastError = err
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError))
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

  // Drop trailing unanswered user turn so the final user question stays cleanly alternating
  while (contents.length > 0 && contents[contents.length - 1]?.role === 'user') {
    contents.pop()
  }

  contents.push({
    role: 'user',
    parts: [{ text: question.trim() }]
  })

  return contents
}

export async function askRepoQuestionWithGemini(
  apiKey: string,
  params: {
    owner: string
    repo: string
    question: string
    history: RepoChatMessage[]
    model?: string
  }
): Promise<string> {
  const ctx = getRepoChatContext(params.owner, params.repo)
  if (!ctx) {
    throw new Error(
      'Repository context is no longer loaded in memory. Please re-open or analyze the repository first.'
    )
  }

  const systemInstruction = `You are RepoLens, a friendly guide helping a non-technical reader understand a GitHub repository. Answer in 2 to 4 concise, plain-English sentences with zero technical jargon. Base your answer strictly on the loaded repository directory structure and analysis below; if something is not shown there, clearly say so without guessing.

Loaded Repository: ${params.owner}/${params.repo}

Directory Structure:
${ctx.treeSummary}

Plain-English Analysis JSON:
${ctx.analysisJson}`

  const contents = buildQaContents(params.history, params.question)

  const ai = new GoogleGenAI({ apiKey })
  const primaryModel = resolveModel(params.model)

  return executeWithGeminiBackoff(primaryModel, async (activeModel) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => {
      controller.abort(new Error('Gemini Q&A request timed out after 30 seconds'))
    }, GEMINI_QA_TIMEOUT_MS)

    try {
      const response = await ai.models.generateContent({
        model: activeModel,
        contents,
        config: {
          abortSignal: controller.signal,
          systemInstruction
        }
      })

      const text = response.text?.trim()
      if (!text) {
        throw new Error('Gemini returned an empty answer.')
      }
      return text
    } finally {
      clearTimeout(timeout)
    }
  })
}
