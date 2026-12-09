import { useEffect, useState, type FormEvent } from 'react'
import { ExternalLink, Eye, EyeOff, KeyRound, Save, Trash2, X } from 'lucide-react'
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
const GITHUB_TOKEN_HELP_URL = 'https://github.com/settings/tokens'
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
  const [githubToken, setGithubToken] = useState('')
  const [selectedPreset, setSelectedPreset] = useState<string>(DEFAULT_GEMINI_MODEL)
  const [customModel, setCustomModel] = useState('')
  const [showGemini, setShowGemini] = useState(false)
  const [showGithub, setShowGithub] = useState(false)
  const [saving, setSaving] = useState(false)
  const [cacheNotice, setCacheNotice] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen && initialSettings) {
      setGeminiApiKey(initialSettings.geminiApiKey)
      setGithubToken(initialSettings.githubToken)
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
      const updated = await window.repoPlain.saveSettings({
        geminiApiKey: geminiApiKey.trim(),
        githubToken: githubToken.trim(),
        geminiModel: resolvedModel
      })
      onSaved(updated)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const handleClearCache = async () => {
    const removed = await window.repoPlain.clearCache()
    setCacheNotice(
      removed === 0
        ? 'Local cache is already empty.'
        : `Cleared ${removed} cached repo ${removed === 1 ? 'analysis' : 'analyses'}.`
    )
  }

  return (
    <div className="absolute inset-0 z-30 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 rounded-2xl">
      <div className="w-full max-h-[calc(100%-0.5rem)] overflow-y-auto custom-scrollbar rounded-xl bg-slate-900 border border-slate-700/80 shadow-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <span>API Settings</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="gemini-key" className="text-xs font-medium text-slate-200">
                Gemini API Key <span className="text-rose-400">*</span>
              </label>
              <button
                type="button"
                onClick={() => onOpenExternal(GEMINI_KEY_HELP_URL)}
                className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                <span>Get a free Gemini key</span>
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
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700 focus:border-indigo-500 focus:outline-none px-3 py-2 pr-9 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setShowGemini((v) => !v)}
                aria-label={showGemini ? 'Hide Gemini API key' : 'Show Gemini API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                {showGemini ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Stored locally on your device and used only in the desktop background process.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="gemini-model" className="block text-xs font-medium text-slate-200">
              Gemini Model
            </label>
            <select
              id="gemini-model"
              value={selectedPreset}
              onChange={(e) => setSelectedPreset(e.target.value)}
              className="w-full rounded-lg bg-slate-950/80 border border-slate-700 focus:border-indigo-500 focus:outline-none px-3 py-2 text-xs text-white"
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
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700 focus:border-indigo-500 focus:outline-none px-3 py-2 text-xs text-white placeholder:text-slate-500"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="github-token" className="text-xs font-medium text-slate-200">
                GitHub Token <span className="text-slate-500">(Optional)</span>
              </label>
              <button
                type="button"
                onClick={() => onOpenExternal(GITHUB_TOKEN_HELP_URL)}
                className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                <span>Create token</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </button>
            </div>
            <div className="relative">
              <input
                id="github-token"
                type={showGithub ? 'text' : 'password'}
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder="ghp_... or github_pat_..."
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700 focus:border-indigo-500 focus:outline-none px-3 py-2 pr-9 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setShowGithub((v) => !v)}
                aria-label={showGithub ? 'Hide GitHub token' : 'Show GitHub token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                {showGithub ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Raises GitHub API limit from 60 to 5,000 requests/hr.
            </p>
          </div>

          {cacheNotice && (
            <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-md px-2.5 py-1.5">
              {cacheNotice}
            </p>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleClearCache}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Cache</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
