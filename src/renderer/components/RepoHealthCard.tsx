import { Check } from 'lucide-react'
import type {
  HealthVerdictBadge,
  LicenseTier,
  RepoActivityStatus,
  RepoHealthCard as RepoHealthCardData,
  SetupFrictionLevel
} from '../../shared/types'

interface RepoHealthCardProps {
  health: RepoHealthCardData
}

const VERDICT_DOT_COLOR: Record<HealthVerdictBadge, string> = {
  Recommended: 'bg-[#22C55E]',
  'Use With Caution': 'bg-[#F5A623]',
  'Reference Only': 'bg-[#A1A1AA]',
  Archived: 'bg-[#FF4545]'
}

const ACTIVITY_DOT_COLOR: Record<RepoActivityStatus, string> = {
  active: 'bg-[#22C55E]',
  maintained: 'bg-[#22C55E]',
  slowing: 'bg-[#F5A623]',
  stale: 'bg-[#FF4545]',
  archived: 'bg-[#FF4545]'
}

const LICENSE_DOT_COLOR: Record<LicenseTier, string> = {
  permissive: 'bg-[#22C55E]',
  copyleft: 'bg-[#F5A623]',
  restrictive: 'bg-[#F5A623]',
  none: 'bg-[#FF4545]'
}

const SETUP_DOT_COLOR: Record<SetupFrictionLevel, string> = {
  plug_and_play: 'bg-[#22C55E]',
  moderate: 'bg-[#F5A623]',
  heavy: 'bg-[#FF4545]'
}

export function RepoHealthCard({ health }: RepoHealthCardProps) {
  return (
    <section className="bg-[#111111] border border-[#242424] rounded-lg p-3 space-y-2.5 selectable-text">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
          SHOULD I USE THIS?
        </span>
        <span className="bg-[#0A0A0A] border border-[#262626] px-2 py-0.5 rounded-full text-[10px] font-mono text-[#EDEDED] inline-flex items-center gap-1.5 shrink-0">
          <span
            className={`w-1.5 h-1.5 rounded-full ${VERDICT_DOT_COLOR[health.verdict_badge]}`}
          />
          <span>{health.verdict_badge}</span>
        </span>
      </div>

      {/* Verdict One-Liner */}
      <p className="text-xs text-[#EDEDED] leading-snug">{health.verdict_one_liner}</p>

      {/* 3-Row Diagnostic Table */}
      <div className="bg-[#0A0A0A] border border-[#242424] rounded-md divide-y divide-[#242424]">
        {/* Activity Row */}
        <div className="px-2.5 py-2 flex items-start gap-2">
          <span className="text-[10px] font-mono text-[#71717A] w-16 shrink-0 pt-0.5">
            ACTIVITY
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${ACTIVITY_DOT_COLOR[health.maintenance.status]}`}
              />
              <span className="text-[11px] font-medium text-[#EDEDED] truncate">
                {health.maintenance.label}
              </span>
            </div>
            <p className="text-[11px] text-[#A1A1AA] leading-snug">
              {health.maintenance.detail}
            </p>
          </div>
        </div>

        {/* License Row */}
        <div className="px-2.5 py-2 flex items-start gap-2">
          <span className="text-[10px] font-mono text-[#71717A] w-16 shrink-0 pt-0.5">
            LICENSE
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${LICENSE_DOT_COLOR[health.license.tier]}`}
              />
              <span className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#242424] font-mono text-[10px] text-[#EDEDED] leading-none">
                {health.license.spdx}
              </span>
            </div>
            <p className="text-[11px] text-[#A1A1AA] leading-snug">
              {health.license.plain_english}
            </p>
          </div>
        </div>

        {/* Setup Row */}
        <div className="px-2.5 py-2 flex items-start gap-2">
          <span className="text-[10px] font-mono text-[#71717A] w-16 shrink-0 pt-0.5">
            SETUP
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${SETUP_DOT_COLOR[health.setup_friction.level]}`}
              />
              <span className="text-[11px] font-medium text-[#EDEDED] truncate">
                {health.setup_friction.label}
              </span>
            </div>
            <p className="text-[11px] text-[#A1A1AA] leading-snug">
              {health.setup_friction.detail}
            </p>
          </div>
        </div>
      </div>

      {/* Maturity Signals Row */}
      {health.maturity_signals.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {health.maturity_signals.map((signal, idx) => (
            <span
              key={idx}
              className="bg-[#0A0A0A] border border-[#242424] text-[10px] font-mono text-[#A1A1AA] px-1.5 py-0.5 rounded"
            >
              {signal}
            </span>
          ))}
        </div>
      )}

      {/* Red Flags Block */}
      {health.red_flags.length > 0 ? (
        <div className="bg-[#1A0808] border border-[#3F1515] rounded-md p-2 space-y-1.5">
          {health.red_flags.map((flag, idx) => (
            <div key={idx} className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    flag.severity === 'warning' ? 'bg-[#FF4545]' : 'bg-[#F5A623]'
                  }`}
                />
                <span className="text-[11px] font-medium text-[#EDEDED]">{flag.title}</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA] leading-snug pl-3">
                {flag.explanation}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
          <Check className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
          <span>No major red flags detected</span>
        </div>
      )}
    </section>
  )
}
