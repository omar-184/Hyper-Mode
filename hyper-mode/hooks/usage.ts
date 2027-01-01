import type { SessionRateLimit } from 'claude-code'

const SHORT: Record<string, string> = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }
const LONG: Record<string, string> = { five_hour: '5-hour limit', seven_day: 'Weekly limit', spend_limit: 'Spend limit' }
const LIMIT_TEXT = /(hit|reached) your (usage |session |weekly )?limit|usage limit|limit (will )?resets?/i

export const shortName = (kind: string) => SHORT[kind] ?? kind
export const longName = (kind: string) => LONG[kind] ?? kind

export function inWords(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  const h = Math.floor(minutes / 60)
  const m = minutes % 60

  if (h >= 48) {
    return `${Math.floor(h / 24)}d ${h % 24}h`
  }

  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

export function ago(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) {
    return 'just now'
  }
  if (minutes < 60) {
    return `${minutes}m ago`
  }
  const hours = Math.round(minutes / 60)

  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}

export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export const resetTime = (l: SessionRateLimit): number | null => {
  const at = Date.parse(l.resetsAt ?? '')

  return Number.isNaN(at) ? null : at
}

export function statusLine(limits: readonly SessionRateLimit[], now: number): string | undefined {
  if (limits.length === 0) {
    return undefined
  }
  const parts = limits.map(l => `${shortName(l.kind)} ${Math.round(l.percentUsed)}%`)
  const soonest = limits
    .filter(l => l.percentUsed >= 50)
    .map(resetTime)
    .filter(at => at !== null)
    .sort((a, b) => a - b)[0]

  return [...parts, ...(soonest === undefined ? [] : [`resets in ${inWords(soonest - now)}`])].join(' · ')
}

/** The exhausted window to wait for: the one at 100%, else the fullest with a reset time. */
export function exhausted(limits: readonly SessionRateLimit[]): SessionRateLimit | undefined {
  const withReset = limits.filter(l => resetTime(l) !== null)
  const full = withReset.filter(l => l.percentUsed >= 100)

  return [...(full.length > 0 ? full : withReset)].sort((a, b) => b.percentUsed - a.percentUsed)[0]
}

const seen = new Set<string>()

/** The windows at 90% or more that `use` has not been told about yet; each is named once until it resets. */
export function newlyTight(limits: readonly SessionRateLimit[], use: string): SessionRateLimit[] {
  return limits.filter(l => {
    const key = `${use}:${l.kind}:${l.resetsAt ?? ''}`
    if (l.percentUsed < 90 || seen.has(key)) {
      return false
    }
    seen.add(key)

    return true
  })
}

/** The engine's own notice opens with these words; an answer that merely mentions limits does not. */
export const isLimitNotice = (answer: string, reason: string) =>
  LIMIT_TEXT.test(answer) && (reason === 'error' || /^You['’]ve (hit|reached) your /.test(answer))
