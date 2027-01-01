import type { Card, Mode, Owner } from '../types'

// The closing comment, and code: one shown as code is an example. An unclosed last line is a comment still being typed.
const CARD = /```[\s\S]*?```|`[^`\n]*`|<!--\s*next:([\s\S]*?)-->|<!--(?![\s\S]*-->)[^\n]*$/gi
const NONE = /^(?:none|nothing|n\/a|no|-+|—)?\.?$/i
const NO_STEP = /^(?:none|nothing)\b/i
const WAITING = /^(?:wait|await|your (?:answer|reply|call|choice|decision))/i

// A step is judged part by part, each by its first verb: "fix it, then push", "commit & push".
const PARTS = /[,;:.]\s+|\s+(?:and|then)\s+|\s*[&+]\s*|(?<=\b(?:commit|merge|push|tag))\/(?=[a-z]+\b)/i
const LEAD_IN = /^(?:(?:and|then|now|next|first|finally|also|please|just|start|begin|finish|go on|go ahead|by|to|run|git|gh)\s+)+/i

/** Parts that cannot be taken back, or are the person's to settle, however the reply labelled the step. */
const ASK_FIRST: readonly RegExp[] = [
  // Sends, publishes, deletes or pays. Not the nouns: "push button", "release notes", "post-op".
  /^(?:(?:re|force|bulk)[- ]?)?(?:send|e-?mail|reply|forward|messag|shar|post|submit|upload|publish|push|releas|deploy|delet|eras|wipe|prun|discard|overwrit|uninstall|pay|buy|purchas|renew|subscrib|approv)(?:e|t?ing)?\b(?!-|\s+(?:buttons?|icons?|widgets?|box|labels?|fields?|notifications?|notes|nothing|op)\b)/i,
  /^(?:squash[- ])?merg(?:e|ing)\b(?!.*\b(?:tables?|lists?|sections?|cells?|columns?|rows?|paragraphs?|duplicates?)\b)/i,
  /^order(?:ing)?\b(?!\s+(?:by|of|set)\b|.*\blist\b)/i,
  /^upgrade\b.*\b(?:plan|tier|subscription)\b/i,
  // Puts something where others see it.
  /^(?:go|make|put|take|set|turn|bring|update|sync)\b.*\b(?:live|online|public|paid|production)\b(?!-)/i,
  /^(?:open|raise|create|make|cut|tag)\b.*\b(?:PR|pull request|release)\b(?!\s+notes)/i,
  /^(?:create|add|put|sync|set|copy|move|save)\b.*\b(?:(?:to|on) GitHub|secrets?)\b/i,
  // Clears away what may be the only copy.
  /^(?:remove|clean|clear|tidy|drop|empty|(?:hard[- ])?reset|restore|revert)\b.*\b(?:branch(?:es)?|worktrees?|stash|trash|bin|backups?|database|folders?|accounts?|repos?|origin|copies|history)\b/i,
  // Settles a clinical point.
  /^(?:confirm|settle|decide|set|use|change|choose|pick|agree|raise|lower)\b.*(?:\b(?:dos(?:es?|age|ing)|cut-?offs?|thresholds?|ceilings?|contraindications?)\b|\d\s*(?:mg|mcg|micrograms?|g|ml|units?|mmol)\b)/i,
]
// A step that only starts once the person agrees: "set the secrets once approved", "add the tour if wanted".
const ONCE_AGREED = /\b(?:if|once|when|after)\b[^,;]*\b(?:approv\w*|asked|wanted|you want|agreed?|confirm(?:s|ed)?|says? yes|go-ahead|(?:'s|your) (?:go|ok|yes))\b/i

const asksFirst = (next: string) =>
  ONCE_AGREED.test(next) ||
  next.split(PARTS).some(part => {
    const bare = part.replace(/^\W+/, '').replace(LEAD_IN, '')

    return ASK_FIRST.some(risky => risky.test(bare))
  })

const clean = (s: string) => s.trim().replace(/\s+/g, ' ')
/** Longer than this is no button: the person sees every word it sends. */
const MAX_REPLY = 40
const MAX_REPLIES = 3
const asReplies = (list: readonly string[]) =>
  [...new Set(list.map(s => clean(s).replace(/^["“'`]+|["”'`]+$/g, '')))]
    .filter(s => s !== '' && s.length <= MAX_REPLY && !/^(?:none|n\/a|-+|—)$/i.test(s))
    .slice(0, MAX_REPLIES)

const items = (s: string) => (NONE.test(clean(s)) ? [] : s.split(';').map(clean).filter(x => !NONE.test(x)))

function ownerOf(by: string, next: string, you: readonly string[]): Owner {
  if (NONE.test(next) || NO_STEP.test(next)) {
    return you.length > 0 ? 'you' : 'wait'
  }
  if (WAITING.test(next) && !/^(?:you|approve)/i.test(by)) {
    return 'wait'
  }
  if (/approv|\b(?:ok|yes)\b/i.test(by)) {
    return 'approve'
  }
  // Without a label, or with one that is none of the four, it asks first.
  const said = (['claude', 'you', 'wait'] as const).find(owner => by.toLowerCase().startsWith(owner)) ?? 'approve'

  return said === 'claude' && asksFirst(next) ? 'approve' : said
}

/** The next-step comment that closes a reply. Reads the older three-field form too. */
export function parseCard(answer: string): Card | null {
  const last = [...answer.matchAll(CARD)].flatMap(found => found[1] ?? []).pop()
  if (last === undefined) {
    return null
  }
  const fields: Record<string, string> = {}
  for (const part of `next:${last}`.split(/\|\s*(?=(?:by|you|left|say)\s*:)/i)) {
    const colon = part.indexOf(':')
    fields[part.slice(0, colon).trim().toLowerCase()] = part.slice(colon + 1)
  }
  const next = clean(fields.next ?? '')
  const you = items(fields.you ?? '')
  const say = asReplies((fields.say ?? '').split(';'))
  const by = ownerOf(clean(fields.by ?? ''), next, you)

  return {
    next: NONE.test(next) ? '' : next,
    by: by === 'wait' && say.length > 0 ? 'you' : by,
    you,
    left: items(fields.left ?? ''),
    ...(say.length > 0 && { say }),
  }
}

const QUOTED = /["“`'][^"“”`']+["”`']/g
// `reply "start"`, `reply "a" or "b"`. Not a reply to somebody else: `reply "thanks" to the ward`, `ask them to reply "yes"`.
const REPLY_WITH =
  /(?:^|,\s*|^(?:just|please|then)\s+)(?:reply|say|answer|respond)(?:\s+with)?:?\s+((?:["“`'][^"“”`']+["”`'](?:\s*(?:,|\/|\bor\b)\s*)*)+)(?!\s*(?:(?:to|in|on)\s+(?:the|them|him|her|their|his|it|this|that|dr|prof)\b))/i

/** The replies the row offers as buttons. Without a `say` field, those the comment names in quotes. */
export function repliesOf(card: Card): string[] {
  if (card.by !== 'you') {
    return []
  }

  return card.say ?? asReplies([...card.you, card.next].flatMap(text => REPLY_WITH.exec(text)?.[1]?.match(QUOTED) ?? []))
}

const AGREES = /^(?:yes|ok(?:ay)?|sure|go(?: ahead)?|start|do it|proceed|continue)\b[\s,:.!-]*/i
const DECLINES = /^(?:no|not|skip|later|stop|cancel|wait|keep|leave|do not|don['’]?t)\b/i
const DOSE = /\d\s*(?:mg|mcg|micrograms?|g|ml|units?|mmol)\b/i
const REPLY_WORDS = /^(?:reply|say|answer|respond)(?:\s+with)?:?\s+(?:["“`'][^"“”`']+["”`']|\S+)(?:\s*(?:,|\/|\bor\b)\s*["“`'][^"“”`']+["”`'])*\s*/i
const TO_CLAUDE = /^(?:send|share|upload|post|paste)\b.*\b(?:me|here|claude|this chat)\b/i

/** Whether a reply may approve something that cannot be taken back, so it takes a second press. */
export function needsSecondPress(reply: string, card: Card): boolean {
  if (asksFirst(reply) || asksFirst(reply.replace(AGREES, '')) || DOSE.test(reply)) {
    return true
  }

  return !DECLINES.test(reply) && [card.next, ...card.you].map(s => s.replace(REPLY_WORDS, '')).some(s => !TO_CLAUDE.test(s) && asksFirst(s))
}

/** A reply as the person sees it: the row already shows what the comment says. */
export const withoutCard = (answer: string): string => answer.replace(CARD, found => (found.startsWith('`') ? found : ''))

/** Only this wording asks for a yes to a whole plan. Anything else in Plan mode is one step, approved as one step. */
export const startsPlan = (card: Card, mode: Mode): boolean => mode === 'plan' && /^start (?:the|this) plan\b/i.test(card.next)

/** A reply that is, or holds, a handoff note: its title and its text without the closing comment. `<title>` is only the shape of one. */
export function parseNote(answer: string): { title: string; text: string } | null {
  const start = /^# Handoff:[ \t]*([^\s<].*)$/im.exec(answer)
  if (!start) {
    return null
  }

  return { title: clean(start[1] ?? ''), text: withoutCard(answer.slice(start.index)).trim() }
}
