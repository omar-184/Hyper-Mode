// Key formats that are never anything else, so they are cut whatever the sentence around them says.
const KEYS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bAIza[\w-]{30,}/g, // Google
  /\bAQ\.[\w-]{30,}/g, // Google, the newer form
  /\bGOCSPX-[\w-]{20,}/g, // Google sign-in secret
  /\bsk-(?=[\w-]*\d)[\w-]{20,}/g, // Anthropic, OpenAI
  /\b(?:sk|rk)_(?:live|test)_\w{16,}/g, // Stripe
  /\b(?:whsec|sb_secret|gsk|ntn|vcp|nfp|r8)_(?=\w*\d)[\w-]{16,}/g, // Stripe webhook, Supabase, Groq, Notion, Vercel, Netlify, Replicate
  /\bpplx-[A-Za-z0-9]{20,}/g, // Perplexity
  /\bSG\.[\w-]{16,}\.[\w-]{16,}/g, // SendGrid
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/g, // GitHub
  /\bglpat-[\w-]{20,}/g, // GitLab
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS
  /\bxox[abeoprs]-[\w-]{10,}/g, // Slack
  /\bhttps:\/\/(?:hooks\.slack\.com\/services|discord(?:app)?\.com\/api\/webhooks)\/[\w/-]{20,}/g, // webhook addresses
  /\b(?:hf|npm|re|sbp)_[A-Za-z0-9]{20,}/g, // Hugging Face, npm, Resend, Supabase
  /\b\d{8,10}:[\w-]{35}(?![\w-])/g, // Telegram bot
  /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{10,}/g, // signed tokens
]

const VALUE = '([^\\s"\'`,;<>]{6,})'
const has = (value: string, ...all: RegExp[]) => all.every(r => r.test(value))
// Code, a variable, a path, a mask, a rule about passwords, a measurement or a stand-in: not a secret.
const NOT_SECRET =
  /^(?:[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)+$|[\w$.]+\(|[$%]|(?:[a-z]:|[.~]{0,2})[\\/]|https?:|[*•.x]+$|\[|\d{4}-\d\d-\d\d|\d+-?(?:char|digit|letter)|[\d.–-]+[cmuµμ]?[ms]$|(?:min|max|your|changeme|example|placeholder)\b|changeme)/i

/** Places where a secret follows its name: what comes before it is kept, the value goes when `isSecret` says so. */
const NAMED: readonly { find: RegExp; isSecret: (value: string, before: string) => boolean }[] = [
  // DB_PASSWORD=x, "password": "x", the password is: x, my password is x
  {
    find: new RegExp(`\\b((?:[\\w-]*[_-])?(?:pass(?:word|wd|code)?|pwd|pw)["']?(?:\\s+is\\b)?\\s*[:=]\\s*["']?|pass(?:word|code)\\s+is\\s+["']?)${VALUE}`, 'gi'),
    // On its own "pass" is often a mark and "PW" a measurement: a figure after one of those stays.
    isSecret: (v, before) => has(v, /\d/) && (has(v, /[a-z]/i) || !/^(?:pass|pw)\W/i.test(before)),
  },
  // login dr.x password x
  { find: new RegExp(`\\b(pass(?:word|code)\\s+)${VALUE}`, 'gi'), isSecret: v => v.length >= 8 && has(v, /\d/, /[A-Z!@#$^&*]/) },
  // API_KEY=x, "client_secret": "x", accessToken: x
  {
    find: new RegExp(`\\b([\\w-]*(?:secret|token|credentials?|(?:api|access|private|service|auth)[_-]?key)(?:[_-][\\w-]+)?["']?\\s*[:=]\\s*["']?)${VALUE}`, 'gi'),
    isSecret: v => v.length >= 16 && has(v, /\d/, /[a-z]/i),
  },
  { find: /\b(Bearer\s+)([\w.~+/=-]{20,})/g, isSecret: v => has(v, /\d/) },
  { find: /(\s(?:-u|--user)\s+["']?[^\s:"']+:)([^\s"']{4,})/g, isSecret: () => true }, // curl -u name:x
  { find: /\b(PIN(?: code| number)?\s*(?:is\b|[:=])\s*)(?!(?:19|20)\d\d\b)(\d{4,8})\b/g, isSecret: () => true },
  // scheme://user:x@host, but not http://localhost:3000/@fs
  { find: /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)(?!\d+(?:\/|\s|$))(\S{4,}?)(?=@[\w.-]+(?::\d+)?(?:[/?\s"']|$))/gi, isSecret: () => true },
]
const TEST_LOGIN = /\b(?:test|demo|dummy|fake|example|sample)[\s-]+(?:log-?in|user|account|password|passcode|credentials?)\b/i

const BLANK = /\[(?:FILL|TBD|PLACEHOLDER)\b[^\]\n]{0,120}\]|\[(?:INSERT|ENTER|PASTE)[:\s][^\]\n]{1,120}\]|\[YOUR\s[^\]\n:]{1,120}\]|<your\b[^>\n]{0,60}>/gi

/** The text with passwords and keys cut out, and how many there were. */
export function cutKeys(text: string): { text: string; count: number } {
  let count = 0
  const cut = (what: string) => {
    count += 1

    return `[${what} removed]`
  }
  const isCut = /^\[(?:key|password) removed\]/
  const out = KEYS.reduce((left, key) => left.replace(key, () => cut('key')), text)
    .split('\n')
    .map(line =>
      TEST_LOGIN.test(line)
        ? line
        : NAMED.reduce(
            (left, { find, isSecret }) =>
              left.replace(find, (whole: string, before: string, value: string) =>
                isCut.test(value) || NOT_SECRET.test(value) || !isSecret(value, before) ? whole : before + cut('password'),
              ),
            line,
          ),
    )
    .join('\n')

  return { text: out, count }
}

/** Template blanks such as [FILL: file name] that were never filled in, each once. */
export function findBlanks(text: string): string[] {
  return [...new Set(text.match(BLANK) ?? [])]
}
