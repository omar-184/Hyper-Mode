import type { EngineInterface, Timer } from 'claude-code'

import type { Armed, Card, DesignType, Mode, Note, Step } from '../types'
import { needsSecondPress } from './card'
import { chosen, getLibrary } from './design'
import { cutKeys } from './guard'
import { changeProject, getChat, getView, loadProject, setChat, setView, withNote } from './state'
import {
  approveNext, approvePlan, designRules, didMine, doNext, doNextByItself, finishText, HANDOFF_ASK, inForce, isOff, loadNote, RESUME_TEXT, rulesOf,
  saveFirst, STEPS, stillOn, sureReply,
} from './text'
import { ago, exhausted, inWords, longName, newlyTight, resetTime } from './usage'

const PANEL = 'hyper-mode'

export async function openPanel($: EngineInterface) {
  await getLibrary($, true)
  await $.ui.open({ id: PANEL, title: 'Hyper Mode', columns: 44 })
}

// ---- What goes to Claude with a prompt ----

/** The person's own i-have-adhd skill, without its header; '' when it is not there. */
async function readAdhdSkill($: EngineInterface): Promise<string> {
  try {
    const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
    const file = await $.fs.read(`${home}/.claude/skills/i-have-adhd/SKILL.md`)

    return file.replace(/^---[\s\S]*?\n---\s*/, '').trim()
  } catch {
    return ''
  }
}

/** What goes to Claude with every prompt: rules it was not given yet, what is off now, a reminder of the rest, and low usage once. */
export async function notesForClaude($: EngineInterface): Promise<string[]> {
  // A new chat gets its folder with its first message: its handoff notes are read then.
  await loadProject($)
  const chat = await getChat($)
  const { mode, isAdhd, isClinical, told, isLost, toldSkills } = chat
  const library = chat.isDesign ? await getLibrary($) : { folder: '', skills: [] }
  const skills = chosen(chat, library)
  const names = skills.map(s => s.name).join()
  const on = inForce(mode, isClinical, isAdhd, skills.length > 0)
  const fresh = on.filter(set => isLost || !told.includes(set) || (set === 'design' && names !== toldSkills))
  const known = on.filter(set => !fresh.includes(set))
  const gone = told.filter(set => !on.includes(set))
  if (gone.includes('clinical')) {
    $.ui.toast('Clinical is off in this chat: Claude stops using its rules.', { timeoutMs: 8000 })
  }
  const skill = fresh.includes('adhd') ? await readAdhdSkill($) : ''
  const now = await $.clock.now()
  const tight = newlyTight((await $.session.usage()).rateLimits, 'claude').map(l => {
    const reset = resetTime(l)

    return saveFirst(
      `${Math.round(l.percentUsed)}% of the ${longName(l.kind).toLowerCase()} is used${reset === null ? '' : `; it resets in ${inWords(reset - now)}`}`,
    )
  })

  // Last, so that a fault above leaves the rules to the next prompt.
  if (fresh.length > 0 || gone.length > 0) {
    await setChat($, { told: on, isLost: false, toldSkills: names })
  }

  return [...gone.map(isOff), ...fresh.map(set => (set === 'design' ? designRules(skills, library.folder) : rulesOf(set, skill))), ...(known.length > 0 ? [stillOn(known)] : []), ...tight]
}

/** This mod's own prompts do not pass its `prompt.submit` hook, so their notes go ahead in a row of their own. */
export async function tellClaude($: EngineInterface) {
  const text = (await notesForClaude($)).join('\n\n')
  if (text !== '') {
    await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
  }
}

/** The person has made a move: anything waiting to run by itself stands down. `isQueued`: its turn is still to come. */
export async function takeOver($: EngineInterface, isQueued: boolean) {
  Object.assign(run, { isOurs: true, isHeld: false, isQueued, isAnswered: true, sent: 0, last: '' })
  await stopCountdown($)
  await disarm($)
  await setView($, { ask: 'none' })
}

// ---- Sending what a press means ----

/**
 * Sends it as the person's, when Claude is free. No press waits for this: one that takes over ten seconds is reported as failed.
 * Stop also throws away what was waiting, so the person is told, and Run stays held.
 */
async function submit($: EngineInterface, prompt: { text: string; consent?: string }, onDropped?: () => Promise<void>) {
  const { drop } = await $.prompt.submit({ ...prompt, asUser: true }).catch(error => ({ drop: String(error) }))
  if (drop !== undefined) {
    Object.assign(run, { isQueued: false, isHeld: true })
    $.ui.toast('Not sent to Claude. Press or type it again if you still want it.', { timeoutMs: 8000 })
    await onDropped?.()
  }
}

let sentAt = 0
/** The buttons pressed while Claude worked, whose message is still to go. */
const waiting = new Set<string>()

/** Sends a press as the person's own words. A double click sends once, and so does a second press while the first waits. */
async function send($: EngineInterface, text: string, consent: string, onDropped?: () => Promise<void>) {
  const now = await $.clock.now()
  if (now - sentAt < 1_000) {
    return
  }
  sentAt = now
  if (waiting.has(consent)) {
    $.ui.toast('That is already waiting. It goes when Claude is done.')

    return
  }
  const { isBusy } = await getView($)
  if (isBusy) {
    $.ui.toast('Claude is still working. This goes next.')
  }
  await takeOver($, isBusy)
  await tellClaude($)
  waiting.add(consent)
  void submit($, { text, consent }, onDropped).finally(() => waiting.delete(consent))
}

export async function pressDo($: EngineInterface, shown: Card) {
  await send($, doNext(shown.next), 'Do it')
}

export async function pressDidMine($: EngineInterface, shown: Card) {
  await send($, didMine(shown.you.length > 0 ? shown.you.join('; ') : shown.next), "I've done it")
}

let askedAt = 0

/** The first press only asks. */
export async function pressApprove($: EngineInterface) {
  askedAt = await $.clock.now()
  await setView($, { ask: 'approve' })
}

/** The yes is a second press on another button, never the tail of a double click. It covers what the row showed, no more. */
export async function pressYes($: EngineInterface, shown: Card, what: 'step' | 'plan' | 'plan in Run mode') {
  if ((await $.clock.now()) - askedAt < 500) {
    return
  }
  if (what === 'plan in Run mode') {
    await setChat($, { mode: 'run' })
  }
  await send($, what === 'step' ? approveNext(shown.next) : approvePlan, 'Yes, approve this')
}

/** Sends a suggested reply word for word. One that may approve something final only asks at first. */
export async function pressReply($: EngineInterface, shown: Card, reply: string) {
  if (needsSecondPress(reply, shown)) {
    askedAt = await $.clock.now()
    await setView($, { ask: 'say', saying: reply })

    return
  }
  await send($, reply, 'Send this reply')
}

export async function pressSureReply($: EngineInterface, reply: string) {
  if ((await $.clock.now()) - askedAt >= 500) {
    await send($, sureReply(reply), 'Yes, send this reply')
  }
}

export async function toggleTick($: EngineInterface, step: Step) {
  await changeProject($, ({ ticks }) => ({ ticks: STEPS.filter(s => (s === step ? !ticks.includes(s) : ticks.includes(s))) }))
}

export async function pressFinish($: EngineInterface, ticks: readonly Step[]) {
  await send($, finishText(ticks, (await getChat($)).isClinical), 'Finish', () => changeProject($, () => ({ ticks: [...ticks] })))
  // A release is approved one at a time: its tick does not stay for the next piece of work.
  await changeProject($, old => ({ ticks: old.ticks.filter(s => s !== 'release') }))
}

export async function pressHandoff($: EngineInterface) {
  await send($, HANDOFF_ASK, 'Save a handoff note')
}

export async function keepNote($: EngineInterface, found: { title: string; text: string }) {
  const note: Note = { title: cutKeys(found.title).text, text: cutKeys(found.text).text, at: await $.clock.now(), isUsed: false }
  await changeProject($, ({ notes }) => ({ notes: withNote(notes, note) }))
  await setView($, { isOfferClosed: true })
  $.ui.toast('Handoff saved. The next chat in this folder offers to load it.', { timeoutMs: 6000 })
}

export async function pressLoad($: EngineInterface, note: Note) {
  const mark = async (isUsed: boolean) => {
    await changeProject($, ({ notes }) => ({ notes: notes.map(n => (n.at === note.at ? { ...n, isUsed } : n)) }))
    await setView($, { isOfferClosed: isUsed })
  }
  await send($, loadNote(note.text, ago((await $.clock.now()) - note.at)), 'Load the handoff note', () => mark(false))
  await mark(true)
}

// ---- Modes ----

export async function chooseMode($: EngineInterface, mode: Mode) {
  await setChat($, { mode })
  await setView($, { ask: 'none' })
  if (mode !== 'run') {
    await stopCountdown($)
  }
  await tellIfBusy($)
}

export async function setClinical($: EngineInterface, isClinical: boolean) {
  await setChat($, { isClinical })
  await tellIfBusy($)
}

/** The first time in a chat, Web & app UI is ticked and the settings fold out, so that the switch does something at once. */
export async function setDesign($: EngineInterface, isDesign: boolean) {
  const isFirst = isDesign && (await getChat($)).designTypes.length === 0
  await setChat($, isFirst ? { isDesign, designTypes: ['ui'] } : { isDesign })
  if (isFirst) {
    await setView($, { design: { isOpen: true, type: null, isAll: false } })
  }
  await tellIfBusy($)
}

export async function toggleDesignType($: EngineInterface, type: DesignType) {
  const { designTypes } = await getChat($)
  await setChat($, { designTypes: designTypes.includes(type) ? designTypes.filter(t => t !== type) : [...designTypes, type] })
  await tellIfBusy($)
}

/** Switches skills of the library on or off by name. */
export async function setDesignSkills($: EngineInterface, names: readonly string[], isOn: boolean) {
  const { designOff } = await getChat($)
  await setChat($, { designOff: [...designOff.filter(n => !names.includes(n)), ...(isOn ? [] : names)] })
  await tellIfBusy($)
}

export async function setAdhd($: EngineInterface, isAdhd: boolean) {
  await setChat($, { isAdhd })
  await tellIfBusy($)
}

/** A switch made while Claude works counts from its next step, not from the next message. */
async function tellIfBusy($: EngineInterface) {
  if ((await getView($)).isBusy) {
    await tellClaude($)
  }
}

// ---- Run mode: sending the next step by itself ----

const RUN_AFTER_MS = 8_000
const MAX_IN_A_ROW = 25

export const run = {
  /** The work under way came from the person or from Run mode, not from a schedule or another agent. */
  isOurs: false,
  /** The person pressed Stop, Pause or Cancel, or saved a handoff: nothing goes by itself until they send something. */
  isHeld: false,
  /** The person's message was sent while Claude worked, so its turn is still to come. */
  isQueued: false,
  /** Something was sent since the next step was read: a reply that names none leaves the old one out of date. */
  isAnswered: false,
  sent: 0,
  last: '',
}

let runTimers: Timer[] = []

export async function stopCountdown($: EngineInterface) {
  runTimers.forEach(t => t.cancel())
  runTimers = []
  if ((await getView($)).countdown !== null) {
    await setView($, { countdown: null })
  }
}

export async function pauseRun($: EngineInterface) {
  run.isHeld = true
  await stopCountdown($)
}

async function sendNext($: EngineInterface, at: number) {
  const due = (await getView($)).countdown
  if (due?.at !== at) {
    return
  }
  await stopCountdown($)
  if ((await $.prompt.read()).text !== '') {
    return // The person is typing: their message comes first.
  }
  run.sent += 1
  run.last = due.next
  run.isAnswered = true
  await tellClaude($)
  void submit($, { text: doNextByItself(due.next) })
}

/** After a reply in Run mode: count down to the next step when Claude can do it alone. */
export async function maybeRunOn($: EngineInterface, shown: Card) {
  if (!run.isOurs || run.isHeld || shown.by !== 'claude' || (await getChat($)).mode !== 'run') {
    return
  }
  if (shown.next === run.last || run.sent >= MAX_IN_A_ROW) {
    const why = shown.next === run.last ? 'the same step came up twice' : `${MAX_IN_A_ROW} steps in a row`
    $.ui.toast(`Run paused: ${why}. Press Do it to go on.`, { timeoutMs: 8000 })

    return
  }
  const at = (await $.clock.now()) + RUN_AFTER_MS
  await setView($, { countdown: { at, next: shown.next } })
  runTimers = [
    $.clock.after(RUN_AFTER_MS, () => void sendNext($, at)),
    $.clock.every(1_000, () => $.ui.invalidate('ui.render')),
  ]
}

// ---- Usage limit: carrying on after the reset ----

// The desktop app sends its own resume about 100 seconds after a reset. This is the fallback, so it waits longer.
const GRACE_MS = 4 * 60_000
const MAX_ATTEMPTS = 3

let resumeTimers: Timer[] = []

function stopResumeTimers() {
  resumeTimers.forEach(t => t.cancel())
  resumeTimers = []
}

export async function disarm($: EngineInterface) {
  stopResumeTimers()
  if ((await getView($)).armed !== null) {
    await setView($, { armed: null })
  }
}

export async function cancelResume($: EngineInterface) {
  run.isHeld = true
  await disarm($)
}

export async function resume($: EngineInterface, at: number) {
  const { armed } = await getView($)
  if (armed?.at !== at) {
    return
  }
  stopResumeTimers()
  // Keep the count of attempts, but stop showing the wait.
  await setView($, { armed: { ...armed, at: 0 } })
  await tellClaude($)
  void submit($, { text: RESUME_TEXT })
}

export async function schedule($: EngineInterface, armed: Armed) {
  stopResumeTimers()
  await setView($, { armed })
  resumeTimers = [
    $.clock.after(Math.max(1_000, armed.at - (await $.clock.now())), () => void resume($, armed.at)),
    $.clock.every(60_000, () => $.ui.invalidate('ui.render')),
  ]
}

/** After a turn: line up a resume if it ended on a usage limit, and clear one if it did not. */
export async function watchLimit($: EngineInterface, reason: string, isNotice: boolean) {
  if (reason === 'answer' && !isNotice) {
    await disarm($)

    return
  }
  const { rateLimits } = await $.session.usage()
  if (run.isHeld || (!isNotice && !rateLimits.some(l => l.percentUsed >= 100))) {
    return
  }
  const { armed } = await getView($)
  // While it waits, background agents that end hit the same limit. Only a resume that was sent counts as an attempt.
  const isWaiting = armed !== null && armed.at > 0
  const attempts = (armed?.attempts ?? 0) + (isWaiting ? 0 : 1)
  if (attempts > MAX_ATTEMPTS) {
    await disarm($)
    $.ui.toast(`Stopped after ${MAX_ATTEMPTS} automatic resumes hit the limit again.`, { timeoutMs: 10_000 })

    return
  }
  const window = exhausted(rateLimits)
  if (window?.resetsAt === undefined) {
    $.ui.toast('Usage limit hit, but no reset time was given, so nothing is scheduled.', { timeoutMs: 10_000 })

    return
  }
  const at = Date.parse(window.resetsAt) + GRACE_MS
  if (isWaiting && armed.at === at) {
    return
  }
  await schedule($, { at, attempts })
  $.ui.toast(`Usage limit hit. Claude carries on in ${inWords(at - (await $.clock.now()))}.`, { timeoutMs: 8000 })
}
