import { GoogleGenAI, Type, type Content, type Schema } from '@google/genai'
import {
  PROVIDER_CONFIGS,
  RepoAnalysisResultSchema,
  type AIProvider,
  type AppSettings,
  type RepoAnalysisResult,
  type RepoChatMessage
} from '../shared/types'
import type { FetchedRepoContext } from './github'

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
  "mermaid_diagram": string // Raw Mermaid flowchart TD with alphanumeric node IDs and double-quoted labels, e.g. flowchart TD\\n  A["User"] --> B["App"]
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

class AIProviderError extends Error {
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
  if (upper.includes('ECONNREFUSED') || upper.includes('FETCH FAILED')) {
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
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': params.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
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

async function generateAnalysisRaw(
  settings: AppSettings,
  prompt: string
): Promise<string> {
  const provider = settings.aiProvider
  const primaryModel = resolveModel(settings)

  if (provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: settings.aiApiKey })
    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      const controller = new AbortController()
      const timeout = setTimeout(() => {
        controller.abort(new Error('Gemini request timed out after 45 seconds'))
      }, ANALYSIS_TIMEOUT_MS)

      try {
        const response = await ai.models.generateContent({
          model: activeModel,
          contents: prompt,
          config: {
            abortSignal: controller.signal,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA
          }
        })
        const text = response.text?.trim()
        if (!text) throw new Error('Gemini returned an empty response')
        return text
      } finally {
        clearTimeout(timeout)
      }
    })
  }

  if (provider === 'anthropic') {
    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      return callAnthropic({
        apiKey: settings.aiApiKey,
        model: activeModel,
        system: STRICT_JSON_SCHEMA_PROMPT,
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
        { role: 'system', content: STRICT_JSON_SCHEMA_PROMPT },
        { role: 'user', content: prompt }
      ],
      jsonMode: true,
      timeoutMs: ANALYSIS_TIMEOUT_MS
    })
  })
}

export async function analyzeRepoWithAI(
  settings: AppSettings,
  context: FetchedRepoContext
): Promise<RepoAnalysisResult> {
  const maxCodeChars = PROVIDER_CONFIGS[settings.aiProvider].maxCodeChars
  const prompt = buildAnalysisPrompt(context, maxCodeChars)
  let lastError: unknown = null

  // Try once, and retry once if JSON extraction / Zod validation fails
  for (let attempt = 0; attempt < 2; attempt++) {
    const rawText = await generateAnalysisRaw(settings, prompt)

    try {
      const jsonText = extractJsonString(rawText)
      const parsedJson: unknown = JSON.parse(jsonText)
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

  throw new Error(formatAIErrorMessage(lastError, settings.aiProvider))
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
    question: string
    history: RepoChatMessage[]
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

  const provider = settings.aiProvider
  const primaryModel = resolveModel(settings)

  if (provider === 'gemini') {
    const contents = buildQaContents(params.history, params.question)
    const ai = new GoogleGenAI({ apiKey: settings.aiApiKey })

    return executeWithBackoff(provider, primaryModel, async (activeModel) => {
      const controller = new AbortController()
      const timeout = setTimeout(() => {
        controller.abort(new Error('Gemini Q&A request timed out after 30 seconds'))
      }, QA_TIMEOUT_MS)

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
        if (!text) throw new Error('Gemini returned an empty answer.')
        return text
      } finally {
        clearTimeout(timeout)
      }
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
