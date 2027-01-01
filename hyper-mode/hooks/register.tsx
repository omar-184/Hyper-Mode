import type { PromptOrigin, Register } from 'claude-code'

import type { Mode } from '../types'
import {
  chooseMode, disarm, keepNote, maybeRunOn, notesForClaude, openPanel, run, schedule, setAdhd, setClinical, setDesign, stopCountdown, takeOver,
  tellClaude, watchLimit,
} from './actions'
import { parseCard, parseNote, withoutCard } from './card'
import { cutKeys, findBlanks } from './guard'
import { drawPanel } from './panel'
import { afterCommand, refreshSoon } from './publish'
import { drawRow } from './row'
import { loadLook, skinOf } from './skin'
import { getChat, getView, loadProject, NAME, setChat, setView } from './state'
import { ADHD_HINT, ALWAYS, blanksLeft, CLINICAL_HINT, DESIGN_HINT, keysRemoved, MODE_HINTS, MODE_NAMES, rulesOf } from './text'
import { isLimitNotice, longName, newlyTight, statusLine } from './usage'

// Prompts nobody typed. Anything else counts as the person's: the desktop app and phones arrive as `sdk` or `bridge`.
const NOT_TYPED = new Set<PromptOrigin['kind']>([
  'plugin', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator',
  'observer', 'observer-activity',
])

// A message that opens with it, so pasted rules that only mention the words change nothing. Dictation writes "mood".
const STOPS_ADHD = /^\W*(?:please\s+)?stop\s+(?:the\s+)?adhd\s+moo?de?\b/i

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'hyper',
      description: 'Open the Hyper Mode panel, or switch mode',
      argumentHint: '[plan | run | check | off | clinical | clinical off | design | design off | adhd | adhd off]',
    })
    await loadProject($)
    await loadLook($)
    // A reload drops timers: the wait for a usage reset is put back, a countdown is not.
    await setView($, { countdown: null })
    const { armed } = await getView($)
    if (armed !== null && armed.at > 0) {
      await schedule($, armed)
    }
    refreshSoon($)

    return started
  })

  on('session.end', async ($, e, next) => {
    run.isOurs = false
    await stopCountdown($)
    await disarm($)
    await setView($, { ask: 'none', isHidden: false, isOfferClosed: false })

    return next(e)
  })

  // A summary may drop the rules, so they go out in full again: at once when Claude is in the middle of its work.
  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    // One made ahead of time (`precompute`) replaces nothing yet.
    if (e.agentId === undefined && e.trigger !== 'precompute' && done.skip === undefined) {
      await setChat($, { isLost: true })
      if ((await getView($)).isBusy) {
        await tellClaude($)
      }
    }

    return done
  })

  // An agent starts with an empty chat, so the Clinical rules go with its task. A fork or a resumed one has them.
  on('agent.spawn', async ($, e, next) => {
    const isBare = !e.fork && e.resume === undefined

    return next(isBare && (await getChat($)).isClinical ? { ...e, prompt: `${e.prompt}\n\n${rulesOf('clinical', '')}` } : e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

    return { sections: [...composed.sections.filter(s => s.id !== ALWAYS.id), ALWAYS] }
  })

  // The arguments of a slash command are cut here; `prompt.submit` cannot rewrite those.
  on('command.run', ($, e, next) => {
    const cut = cutKeys(e.args)
    if (cut.count === 0) {
      return next(e)
    }
    $.ui.toast('Cut a password or key out of that command before it was sent.', { timeoutMs: 10_000 })

    return next({ ...e, args: cut.text })
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'plugin' && e.origin.name === NAME) {
      return next(e)
    }
    if (NOT_TYPED.has(e.origin.kind) || e.isMeta === true) {
      // A finished background task carries on the same piece of work; anything else is not the person's.
      run.isOurs = run.isOurs && e.origin.kind === 'task-notification'
      await stopCountdown($)

      // The rules hold for a scheduled run too: the person reads what it writes. A hidden prompt takes no additions.
      return next(e.isMeta === true ? e : { ...e, context: [...(e.context ?? []), ...(await notesForClaude($))] })
    }
    const cut = cutKeys(e.text)
    const isCut = cut.count > 0 && e.command === undefined
    const blanks = findBlanks(cut.text)
    // One that joins the running turn has no turn of its own to wait for.
    await takeOver($, e.turnId === undefined && (await getView($)).isBusy)
    if (STOPS_ADHD.test(e.text)) {
      await setChat($, { isAdhd: false })
    }
    if (isCut) {
      $.ui.toast(`Cut ${cut.count === 1 ? 'a password or key' : `${cut.count} passwords or keys`} out of your message before it was sent.`, {
        timeoutMs: 10_000,
      })
    }
    if (blanks.length > 0) {
      const [what, them] = blanks.length === 1 ? ['A blank was', 'it'] : [`${blanks.length} blanks were`, 'them']
      $.ui.toast(`${what} not filled in: ${blanks.slice(0, 2).join(', ')}. Claude will fill ${them} or ask.`, { timeoutMs: 10_000 })
    }
    const context = [
      ...(e.context ?? []),
      ...(await notesForClaude($)),
      ...(isCut ? [keysRemoved] : []),
      ...(blanks.length > 0 ? [blanksLeft(blanks)] : []),
    ]

    return next({ ...e, text: isCut ? cut.text : e.text, context })
  }).catch(($, e, next) => next(next.called || e.command !== undefined ? e : { ...e, text: cutKeys(e.text).text }))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      run.isQueued = false
      // A message sent while Claude was finishing has its turn now: the step from before it does not follow.
      await stopCountdown($)
      await setView($, { isBusy: true })
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined) {
      return done
    }
    await setView($, { isBusy: false })
    refreshSoon($)
    if (e.isAborted) {
      // Stop means stop, unless it only made way for a message the person had already sent.
      run.isHeld = !run.isQueued

      return done
    }
    const isNotice = isLimitNotice(e.answer, e.reason)
    await watchLimit($, e.reason, isNotice)
    if (e.reason !== 'answer' || isNotice) {
      return done
    }
    const note = parseNote(e.answer)
    if (note !== null) {
      await keepNote($, note)
      run.isHeld = true // The next chat carries on from the note, not this one.
    }
    const card = parseCard(e.answer)
    if (card !== null) {
      await setChat($, { card })
      await setView($, { ask: 'none', isHidden: false })
      await maybeRunOn($, card)
    } else if (run.isAnswered && note === null) {
      await setChat($, { card: null })
    }
    run.isAnswered = run.isQueued

    return done
  })

  on('session.measure', async ($, e, next) => {
    $.ui.status(statusLine(e.rateLimits, await $.clock.now()))
    for (const l of newlyTight(e.rateLimits, 'toast')) {
      $.ui.toast(`${longName(l.kind)}: ${Math.round(l.percentUsed)}% used`, { timeoutMs: 8000 })
    }
    $.ui.invalidate('ui.render')

    return next(e)
  })

  on('tool.call', { tool: ['Bash', 'PowerShell'] }, async ($, e, next) => {
    const ran = await next(e)
    if (typeof e.command === 'string' && ran.deny === undefined && ran.isError !== true) {
      await afterCommand($, e.command)
    }

    return ran
  })

  on('command.run', { command: 'hyper' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    // Typing it again keeps it on: a safety mode is only switched off by saying so.
    if (word === 'clinical' || word === 'clinical off') {
      await setClinical($, word === 'clinical')

      return { text: word === 'clinical' ? `Clinical is on in this chat. ${CLINICAL_HINT}` : 'Clinical is off in this chat.' }
    }
    if (word === 'design' || word === 'design off') {
      await setDesign($, word === 'design')

      return { text: word === 'design' ? `Design is on in this chat. ${DESIGN_HINT}` : 'Design is off in this chat.' }
    }
    if (word === 'adhd' || word === 'adhd off') {
      await setAdhd($, word === 'adhd')

      return { text: word === 'adhd' ? `ADHD mode is on. ${ADHD_HINT}` : 'ADHD mode is off in this chat.' }
    }
    if (Object.keys(MODE_HINTS).includes(word)) {
      await chooseMode($, word as Mode)

      return { text: `${MODE_NAMES[word as Mode]}. ${MODE_HINTS[word as Mode]}` }
    }
    await setView($, { isHidden: false })
    await loadProject($)
    refreshSoon($)
    await openPanel($)

    return { text: word === '' ? 'Hyper Mode panel opened.' : `No mode called "${word}". Use plan, run, check, off, clinical, clinical off, design, design off, adhd or adhd off.` }
  })

  // The desktop app draws the closing comment as plain text. Only the drawing leaves it out; the stored reply keeps it.
  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    const text = withoutCard(e.props.text)

    return next(text === e.props.text ? e : { ...e, props: { ...e.props, text } })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.props.view.agentId !== undefined) {
      return next(e)
    }

    return (await drawRow($, await skinOf($, $.ui.resolve(e), e.surface), e.props.isWorking, e.props.bodyColumns)) ?? next(e)
  })

  on('ui.render', { component: 'Pane', requestId: 'hyper-mode' }, async ($, e) =>
    drawPanel($, await skinOf($, $.ui.resolve(e), e.surface), e.surface, e.props.placement === 'widget', e.props.bodyColumns),
  )
}
