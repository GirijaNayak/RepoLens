import { useEffect, useState, type FormEvent } from 'react'
import { ExternalLink, Eye, EyeOff, Trash2, X } from 'lucide-react'
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_PRESETS,
  type SettingsStatus
} from '../../shared/types'

interface SettingsModalProps {
  isOpen: boolean
  initialSettings: SettingsStatus | null
  onClose: () => void
  onSaved: (updated: SettingsStatus) => void
  onOpenExternal: (url: string) => void
}

const GEMINI_KEY_HELP_URL = 'https://aistudio.google.com/apikey'
const CUSTOM_MODEL_OPTION = '__custom__'

function isPresetModel(model: string): boolean {
  return (GEMINI_MODEL_PRESETS as readonly string[]).includes(model)
}

export function SettingsModal({
  isOpen,
  initialSettings,
  onClose,
  onSaved,
  onOpenExternal
}: SettingsModalProps) {
  const [geminiApiKey, setGeminiApiKey] = useState('')
  const [selectedPreset, setSelectedPreset] = useState<string>(DEFAULT_GEMINI_MODEL)
  const [customModel, setCustomModel] = useState('')
  const [showGemini, setShowGemini] = useState(false)
  const [saving, setSaving] = useState(false)
  const [cacheNotice, setCacheNotice] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen && initialSettings) {
      setGeminiApiKey(initialSettings.geminiApiKey)
      const currentModel = initialSettings.geminiModel?.trim() || DEFAULT_GEMINI_MODEL
      if (isPresetModel(currentModel)) {
        setSelectedPreset(currentModel)
        setCustomModel('')
      } else {
        setSelectedPreset(CUSTOM_MODEL_OPTION)
        setCustomModel(currentModel)
      }
      setCacheNotice(null)
    }
  }, [isOpen, initialSettings])

  if (!isOpen) return null

  const resolvedModel =
    selectedPreset === CUSTOM_MODEL_OPTION
      ? customModel.trim() || DEFAULT_GEMINI_MODEL
      : selectedPreset

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const updated = await window.repoLens.saveSettings({
        geminiApiKey: geminiApiKey.trim(),
        geminiModel: resolvedModel
      })
      onSaved(updated)
      onClose()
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
          {!geminiApiKey.trim() && (
            <div className="rounded-lg bg-[#1A1205] border border-[#F5A623]/40 px-2.5 py-2 text-xs text-[#F5A623] leading-relaxed">
              Add your Gemini API Key to start summarizing repositories.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="gemini-key" className="text-xs font-medium text-[#EDEDED]">
                  Gemini API Key
                </label>
                <button
                  type="button"
                  onClick={() => onOpenExternal(GEMINI_KEY_HELP_URL)}
                  className="geist-focus inline-flex items-center gap-1 text-[11px] text-[#A1A1AA] hover:text-[#0070F3] transition-colors cursor-pointer rounded"
                >
                  <span>Get API Key</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              </div>
              <div className="relative">
                <input
                  id="gemini-key"
                  type={showGemini ? 'text' : 'password'}
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIza..."
                  className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 pr-9 font-mono text-xs text-[#EDEDED] placeholder:text-[#71717A] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini((v) => !v)}
                  aria-label={showGemini ? 'Hide Gemini API key' : 'Show Gemini API key'}
                  className="geist-focus absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#EDEDED] cursor-pointer rounded"
                >
                  {showGemini ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-[#71717A]">
                Stored locally on your device and used only in the background process.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gemini-model" className="block text-xs font-medium text-[#EDEDED]">
                Gemini Model
              </label>
              <select
                id="gemini-model"
                value={selectedPreset}
                onChange={(e) => setSelectedPreset(e.target.value)}
                className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 font-mono text-xs text-[#EDEDED] transition-colors"
              >
                <option value="gemini-3.5-flash-lite">
                  gemini-3.5-flash-lite (Default — Free Tier)
                </option>
                <option value="gemini-3.8-flash">gemini-3.8-flash</option>
                <option value="gemini-4-neon">gemini-4-neon</option>
                <option value={CUSTOM_MODEL_OPTION}>Custom model ID...</option>
              </select>

              {selectedPreset === CUSTOM_MODEL_OPTION && (
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="e.g. gemini-3.5-flash-lite"
                  aria-label="Custom Gemini model ID"
                  className="w-full rounded-[6px] bg-[#000000] border border-[#242424] focus:border-[#EDEDED] focus:outline-none px-3 py-2 font-mono text-xs text-[#EDEDED] placeholder:text-[#71717A] transition-colors"
                />
              )}
            </div>

            {cacheNotice && (
              <p className="text-[11px] text-[#22C55E] bg-[#111111] border border-[#242424] rounded-[6px] px-2.5 py-1.5">
                {cacheNotice}
              </p>
            )}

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
