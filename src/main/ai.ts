import { GoogleGenAI, type Content, type Schema } from '@google/genai'
import {
  analyzeFileWithAI as sharedAnalyzeFileWithAI,
  analyzeIssueWithAI as sharedAnalyzeIssueWithAI,
  analyzePullRequestWithAI as sharedAnalyzePullRequestWithAI,
  analyzeRepoWithAI as sharedAnalyzeRepoWithAI,
  askRepoQuestionWithAI as sharedAskRepoQuestionWithAI,
  type GeminiTransport
} from '../shared/ai'
import type {
  FetchedFileContext,
  FetchedIssueContext,
  FetchedPullRequestContext,
  FetchedRepoContext
} from '../shared/github'
import type { AppSettings, RepoChatMessage } from '../shared/types'

export {
  AIProviderError,
  buildQaContents,
  executeWithBackoff,
  extractJsonString,
  formatAIErrorMessage,
  getRepoChatContext,
  groundPullRequestFiles,
  groundSourceFiles,
  saveRepoChatContext
} from '../shared/ai'

const callGeminiSdk: GeminiTransport = async (params) => {
  const ai = new GoogleGenAI({ apiKey: params.apiKey })
  const controller = new AbortController()
  const timeout = setTimeout(() => {
    controller.abort(
      new Error(`Gemini request timed out after ${Math.round(params.timeoutMs / 1000)} seconds`)
    )
  }, params.timeoutMs)

  try {
    const config: {
      abortSignal: AbortSignal
      responseMimeType?: string
      responseSchema?: Schema
      systemInstruction?: string
    } = {
      abortSignal: controller.signal
    }
    if (params.responseSchema) {
      config.responseMimeType = 'application/json'
      config.responseSchema = params.responseSchema as unknown as Schema
    }
    if (params.systemInstruction) {
      config.systemInstruction = params.systemInstruction
    }

    const response = await ai.models.generateContent({
      model: params.model,
      contents: params.contents as string | Content[],
      config
    })
    const text = response.text?.trim()
    if (!text) throw new Error('Gemini returned an empty response')
    return text
  } finally {
    clearTimeout(timeout)
  }
}

export function analyzeRepoWithAI(settings: AppSettings, context: FetchedRepoContext) {
  return sharedAnalyzeRepoWithAI(settings, context, callGeminiSdk)
}

export function analyzePullRequestWithAI(
  settings: AppSettings,
  context: FetchedPullRequestContext
) {
  return sharedAnalyzePullRequestWithAI(settings, context, callGeminiSdk)
}

export function analyzeIssueWithAI(settings: AppSettings, context: FetchedIssueContext) {
  return sharedAnalyzeIssueWithAI(settings, context, callGeminiSdk)
}

export function analyzeFileWithAI(settings: AppSettings, context: FetchedFileContext) {
  return sharedAnalyzeFileWithAI(settings, context, callGeminiSdk)
}

export function askRepoQuestionWithAI(
  settings: AppSettings,
  params: {
    owner: string
    repo: string
    contextKey?: string
    question: string
    history: RepoChatMessage[]
  }
) {
  return sharedAskRepoQuestionWithAI(settings, params, callGeminiSdk)
}
