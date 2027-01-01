import { CURRENT } from '../hooks/looks'
import { mock } from 'claude-code/testing'
import type { MockClock } from 'claude-code/testing'
import type { On } from 'claude-code'

export const NOON = Date.parse('2026-12-23T12:00:00Z')

export type World = {
  clock: MockClock
  /** Every prompt that entered, as the hooks left it. */
  sent: { text: string; context: readonly string[]; origin: string }[]
  /** What Claude was handed in rows of their own, ahead of a prompt. */
  told: () => string
  /** What each `git` or `gh` command prints; one not listed fails. */
  git: Record<string, string>
  toasts: string[]
  /** The task each agent was started with. */
  agents: string[]
  files: Record<string, string>
  /** What is remembered across chats; a test may change it as another chat would. */
  store: Record<string, unknown>
  /** The folder this chat is in. */
  root: string
  /** A prompt sent while Claude works waits for the turn to end; here it waits for ever. */
  isStuck: boolean
  /** Stop also throws away a prompt that was waiting. */
  isDropped: boolean
  /** How many prompts this chat holds; 0 makes it a new one. */
  turns: number
  limits: { kind: string; percentUsed: number; resetsAt?: string }[]
}

/** Stands in for the engine beneath the mod: each hook answers what the engine would. */
export function world(on: On): World {
  const session = mock.session(on)
  const made: World = {
    clock: mock.clock(on, { now: NOON }),
    sent: [],
    told: () => JSON.stringify(session.appended().map(row => row.message)),
    git: {},
    toasts: [],
    agents: [],
    files: { 'C:/Users/Me/.claude/skills/i-have-adhd/SKILL.md': '---\nname: i-have-adhd\n---\n\n# i-have-adhd\nTHE FULL SKILL' },
    store: {},
    root: 'E:\\Work\\Site',
    isStuck: false,
    isDropped: false,
    turns: 0,
    limits: [],
  }
  // These tests read the plain look's words and sections, whichever look the workshop has in use.
  on('store.get', (_, e) => ({ value: made.store[e.key] ?? (e.key === 'look' ? { name: "Claude's own", over: CURRENT } : undefined) }) as never)
  on('store.set', (_, e) => {
    made.store[e.key] = e.value

    return { value: undefined } as never
  })
  on('command.register', () => ({ value: { command: 'hyper' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.root', () => ({ value: made.root }))
  on('session.cwd', () => ({ value: made.root }))
  on('session.turns', () => ({ value: made.turns }))
  on('session.usage', () => ({ value: { rateLimits: made.limits } as never }))
  on('fs.list', () => ({ value: [] }) as never)
  mock.env(on, { USERPROFILE: 'C:\\Users\\Me' })
  on('fs.read', (_, e) => {
    const path = e.path.replace(/\\/g, '/')
    const value = made.files[path] ?? Object.entries(made.files).find(([name]) => path.endsWith(`/hyper-mode/${name}`))?.[1]
    if (value === undefined) {
      throw new Error('ENOENT')
    }

    return { value } as never
  })
  on('process.run', (_, e) => {
    const line = JSON.stringify(e)
    const found = Object.keys(made.git).find(command => line.includes(command))

    return { value: { exitCode: found === undefined ? 1 : 0, stdout: made.git[found ?? ''] ?? '', stderr: 'HTTP 404' } } as never
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.submit', async (_, e) => {
    if (made.isStuck) {
      await new Promise(() => undefined)
    }
    if (made.isDropped) {
      return { drop: 'the prompt was removed from the queue before it ran' }
    }
    made.sent.push({ text: e.text, context: e.context ?? [], origin: e.origin.kind })
    made.turns += 1

    return { text: e.text, context: e.context }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('agent.spawn', (_, e) => {
    made.agents.push(e.prompt)

    return { model: 'm', agentId: 'a' } as never
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.toast', (_, e) => {
    made.toasts.push(String((e as { text?: string }).text))

    return { value: undefined }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)

  return made
}

export const START = { cwd: 'E:\\Work\\Site', surface: 'desktop', isInteractive: true } as const

export const reply = (answer: string, more: object = {}) =>
  ({ answer, reason: 'answer', isAborted: false, durationMs: 1, turnId: 't', ...more }) as never

export const closing = (next: string, by: string, you = 'none', left = 'one; two') =>
  `Done.\n<!-- next: ${next} | by: ${by} | you: ${you} | left: ${left} -->`

export const ROW = {
  plugin: 'hyper-mode',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {},
  },
} as const

export const PANE = {
  plugin: 'hyper-mode',
  component: 'Pane',
  requestId: 'hyper-mode',
  props: { title: 'Hyper Mode', isFocused: false, bodyColumns: 44, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

export const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
