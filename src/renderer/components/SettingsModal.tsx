import { useEffect, useState, type FormEvent } from 'react'
import { ExternalLink, Eye, EyeOff, Trash2, X } from 'lucide-react'
import {
  PROVIDER_CONFIGS,
  detectProviderFromApiKey,
  isLocalCustomBaseUrl,
  type AIProvider,
  type SettingsStatus
} from '../../shared/types'
import { isExtensionRuntime } from '../lib/runtime'

interface SettingsModalProps {
  isOpen: boolean
  initialSettings: SettingsStatus | null
  onClose: () => void
  onSaved: (updated: SettingsStatus) => void
  onOpenExternal: (url: string) => void
}

const PROVIDER_ORDER: AIProvider[] = [
  'gemini',
  'openai',
  'anthropic',
  'groq',
  'openrouter',
  'custom'
]

const PROVIDER_KEY_HELP_URLS: Partial<Record<AIProvider, string>> = {
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
  groq: 'https://console.groq.com/keys',
  openrouter: 'https://openrouter.ai/keys'
}

export function SettingsModal({
  isOpen,
  initialSettings,
  onClose,
  onSaved,
  onOpenExternal
}: SettingsModalProps) {
  const [aiApiKey, setAiApiKey] = useState('')
  const [aiProvider, setAiProvider] = useState<AIProvider>('gemini')
  const [aiModel, setAiModel] = useState(PROVIDER_CONFIGS.gemini.defaultModel)
  const [aiCustomBaseUrl, setAiCustomBaseUrl] = useState('')
  const [customEditedProviders, setCustomEditedProviders] = useState<Partial<Record<AIProvider, string>>>({})
  const isExtension = isExtensionRuntime()
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [cacheNotice, setCacheNotice] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen && initialSettings) {
      const provider = initialSettings.aiProvider ?? 'gemini'
      const model = initialSettings.aiModel?.trim() || PROVIDER_CONFIGS[provider].defaultModel
      setAiApiKey(initialSettings.aiApiKey)
      setAiProvider(provider)
      setAiModel(model)
      setAiCustomBaseUrl(initialSettings.aiCustomBaseUrl ?? '')
      setCustomEditedProviders(
        model !== PROVIDER_CONFIGS[provider].defaultModel ? { [provider]: model } : {}
      )
      setSaveError(null)
      setCacheNotice(null)
    }
  }, [isOpen, initialSettings])

  if (!isOpen) return null

  const detectedProvider = detectProviderFromApiKey(aiApiKey)
  const activeConfig = PROVIDER_CONFIGS[aiProvider]
  const keyHelpUrl = PROVIDER_KEY_HELP_URLS[aiProvider]
  const hasAccessReady =
    aiApiKey.trim().length > 0 || (aiProvider === 'custom' && isLocalCustomBaseUrl(aiCustomBaseUrl))

  const switchProvider = (nextProvider: AIProvider) => {
    setAiProvider(nextProvider)
    const remembered = customEditedProviders[nextProvider]
    setAiModel(remembered || PROVIDER_CONFIGS[nextProvider].defaultModel)
  }

  const handleApiKeyChange = (value: string) => {
    setAiApiKey(value)
    const detected = detectProviderFromApiKey(value)
    if (detected && detected !== aiProvider) {
      switchProvider(detected)
    }
  }

  const handleModelChange = (value: string) => {
    setAiModel(value)
    setCustomEditedProviders((prev) => ({
      ...prev,
      [aiProvider]: value
    }))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      const updated = await window.repoLens.saveSettings({
        aiProvider,
        aiApiKey: aiApiKey.trim(),
        aiModel: aiModel.trim() || PROVIDER_CONFIGS[aiProvider].defaultModel,
        aiCustomBaseUrl: aiCustomBaseUrl.trim()
      })
      onSaved(updated)
      onClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save settings.')
    } finally {
      setSaving(false)
    }
  }

  const handleClearCache = async () => {
    const removed = await window.repoLens.clearCache()
    setCacheNotice(
      removed === 0
        ? 'Local cache is already empty.'
        : `Cleared ${removed} cached ${removed === 1 ? 'repository' : 'repositories'}.`
    )
  }

  return (
    <div className="absolute inset-0 z-30 bg-[#000000]/80 backdrop-blur-sm flex items-center justify-center p-3 rounded-xl">
      <div className="w-full max-h-[calc(100%-0.25rem)] overflow-y-auto custom-scrollbar rounded-xl bg-[#0A0A0A] border border-[#242424] shadow-[0_20px_48px_rgba(0,0,0,0.9)] overflow-hidden">
        {/* Pure Black Modal Header */}
        <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#000000] border-b border-[#242424]">
          <span className="text-xs font-semibold tracking-[-0.02em] text-[#EDEDED]">
            RepoLens Settings
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="geist-focus w-6 h-6 rounded flex items-center justify-center text-[#8F8F8F] hover:text-[#EDEDED] hover:bg-[#161616] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-3.5 space-y-3">
          {!hasAccessReady && (
            <div className="rounded-lg bg-[#1A1205] border border-[#F5A623]/40 px-2.5 py-2 text-xs text-[#F5A623] leading-relaxed">
              Add any AI API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to start.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {/* 1. API Key Input First with Live Auto-Detect Badge */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ai-api-key" className="text-xs font-medium text-[#EDEDED]">
                  API Key
                </label>
                {detectedProvider ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#22C55E]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                    <span>{PROVIDER_CONFIGS[detectedProvider].shortLabel} detected</span>
                  </span>
                ) : (
                  keyHelpUrl && (
                    <button
                      type="button"
                      onClick={() => onOpenExternal(keyHelpUrl)}
                      className="geist-focus inline-flex items-center gap-1 text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors cursor-pointer rounded"
                    >
                      <span>Get {activeConfig.shortLabel} key</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                  )
                )}
              </div>
              <div className="relative">
                <input
                  id="ai-api-key"
                  type={showKey ? 'text' : 'password'}
                  value={aiApiKey}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder="Paste AIza..., sk-..., sk-ant-..., or gsk_..."
                  className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 pr-9 font-mono text-xs text-[#EDEDED] placeholder:text-[#71717A] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  className="geist-focus absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#EDEDED] cursor-pointer rounded"
                >
                  {showKey ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* 2. Provider Dropdown */}
            <div className="space-y-1.5">
              <label htmlFor="ai-provider" className="block text-xs font-medium text-[#EDEDED]">
                Provider
              </label>
              <select
                id="ai-provider"
                value={aiProvider}
                onChange={(e) => switchProvider(e.target.value as AIProvider)}
                className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 text-xs text-[#EDEDED] transition-colors"
              >
                {PROVIDER_ORDER.map((key) => (
                  <option key={key} value={key}>
                    {PROVIDER_CONFIGS[key].label}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Model Input + Clickable Preset Chips */}
            <div className="space-y-1.5">
              <label htmlFor="ai-model" className="block text-xs font-medium text-[#EDEDED]">
                Model
              </label>
              <input
                id="ai-model"
                type="text"
                value={aiModel}
                onChange={(e) => handleModelChange(e.target.value)}
                placeholder={activeConfig.defaultModel}
                className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 font-mono text-xs text-[#EDEDED] placeholder:text-[#71717A] transition-colors"
              />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {activeConfig.presets.map((preset) => {
                  const isActive = aiModel.trim() === preset
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleModelChange(preset)}
                      className={`geist-focus px-2 py-0.5 rounded-full font-mono text-[10px] border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#EDEDED] text-[#000000] border-[#EDEDED] font-medium'
                          : 'bg-[#111111] text-[#A1A1AA] border-[#242424] hover:border-[#3F3F46] hover:text-[#EDEDED]'
                      }`}
                    >
                      {preset}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 4. Conditional Base URL Input (Custom OpenAI-Compatible only) */}
            {aiProvider === 'custom' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="ai-custom-base-url"
                  className="block text-xs font-medium text-[#EDEDED]"
                >
                  Base URL
                </label>
                <input
                  id="ai-custom-base-url"
                  type="text"
                  value={aiCustomBaseUrl}
                  onChange={(e) => setAiCustomBaseUrl(e.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                  className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 font-mono text-xs text-[#EDEDED] placeholder:text-[#71717A] transition-colors"
                />
                <p className="text-[11px] text-[#71717A]">
                  Local Ollama (http://localhost:11434/v1) works with an empty API key.
                </p>
                {isExtension && (
                  <p className="text-[11px] text-[#A1A1AA]">
                    Saving a custom URL will ask browser permission to connect to that domain.
                  </p>
                )}
              </div>
            )}

            {saveError && (
              <p className="text-[11px] text-[#FF4545] bg-[#1A0808] border border-[#FF4545]/40 rounded-[6px] px-2.5 py-1.5">
                {saveError}
              </p>
            )}

            {cacheNotice && (
              <p className="text-[11px] text-[#22C55E] bg-[#111111] border border-[#242424] rounded-[6px] px-2.5 py-1.5">
                {cacheNotice}
              </p>
            )}

            <p className="text-[11px] text-[#71717A]">
              {isExtension
                ? 'Shortcut: Alt+Shift+G (customize at chrome://extensions/shortcuts)'
                : 'Shortcut: Ctrl+Shift+G to show or hide RepoLens'}
            </p>

            <div className="flex items-center justify-between pt-2 border-t border-[#242424]">
              <button
                type="button"
                onClick={handleClearCache}
                className="geist-focus inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] text-xs text-[#A1A1AA] hover:text-[#EDEDED] bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Cache</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="geist-focus px-3 py-1.5 rounded-[6px] text-xs text-[#EDEDED] bg-[#0A0A0A] hover:bg-[#1A1A1A] border border-[#262626] hover:border-[#3F3F46] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="geist-focus px-3.5 py-1.5 rounded-[6px] text-xs font-medium text-[#000000] bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
