import { describe, expect, test } from 'claude-code/testing'

import { doNext } from '../hooks/text'
import { closing, NOON, PANE, reply, ROW, START, SURFACES, world } from './world'

const typed = (text: string, kind = 'sdk') => ({ text, wait: false, origin: { kind } }) as never

describe('the reply on screen', () => {
  test('leaves out the closing comment, which the row still reads', async ($, on) => {
    world(on)
    on('ui.render', { component: 'AssistantMessage' }, ($, e) => {
      const { Text } = $.ui.resolve(e)

      return <Text>{JSON.stringify(e.props)}</Text>
    })
    await $.session.start(START)
    await $.turn.complete(reply(closing('fix the menu', 'claude')))
    for (const surface of SURFACES) {
      for (const [text, shown] of [[closing('fix the menu', 'claude'), 'Done.\n'], ['No comment.', 'No comment.']] as const) {
        const ui = await $.ui.mount({ plugin: 'hyper-mode', surface, component: 'AssistantMessage', props: { text, isFirstOfReply: true } })
        expect((await ui.find({ type: 'Text' }))?.text).toBe(JSON.stringify({ text: shown, isFirstOfReply: true }))
        await ui.unmount()
      }
    }
    const row = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect((await row.find({ type: 'Text', text: /fix the menu/ }))?.text).toContain('fix the menu')
    await row.unmount()
  })
})

describe('Run mode', () => {
  test('sends the next step by itself after a pause, and Pause stops it', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'run' } as never)
    await $.prompt.submit(typed('do the list'))
    expect(w.sent[0]?.context.join()).toContain('Work mode: Run')
    expect(w.told()).toBe('[]')

    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await w.clock.advance(7_000)
    expect(w.sent.length).toBe(1)
    await w.clock.advance(1_500)
    expect(w.sent[1]?.text).toContain('Run mode, next step: write the tests')
    expect(w.sent[1]?.text).toContain('approves nothing')

    await $.turn.complete(reply(closing('fix the menu', 'claude')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /Next in/ }))?.text).toBe('Next in 8s: fix the menu')
    await ui.press({ key: 'pause' })
    await w.clock.advance(60_000)
    expect(w.sent.length).toBe(2)
    await ui.unmount()
  })

  test('stops for an approval, for the person, for a repeat, and when it was not asked to run', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await w.clock.advance(60_000)
    expect(w.sent.length).toBe(0)

    await $.command.run({ command: 'hyper', args: 'run' } as never)
    await $.prompt.submit(typed('go'))
    for (const [next, by] of [['push it', 'claude'], ['publish the page', 'approve'], ['pick a colour', 'you'], ['none', 'wait']] as const) {
      await $.turn.complete(reply(closing(next, by)))
      await w.clock.advance(60_000)
      expect(w.sent.length).toBe(1)
    }
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await w.clock.advance(60_000)
    expect(w.sent.length).toBe(2)
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await w.clock.advance(60_000)
    expect(w.sent.length).toBe(2)
    expect(w.toasts.join()).toContain('the same step came up twice')
  })

  test('gives way to a message from the person', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'run' } as never)
    await $.prompt.submit(typed('go'))
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await $.prompt.submit(typed('wait, do this first'))
    await w.clock.advance(60_000)
    expect(w.sent.map(s => s.text)).toEqual(['go', 'wait, do this first'])
  })

  test('does not follow a message sent while Claude was finishing with the step from before it', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'run' } as never)
    await $.prompt.submit(typed('do the list'))
    await $.turn.start({ text: 'do the list', turnId: 't1' } as never)
    await $.prompt.submit(typed('leave the menu alone'))
    await $.turn.complete(reply(closing('fix the menu', 'claude')))
    await $.turn.start({ text: 'leave the menu alone', turnId: 't2' } as never)
    await w.clock.advance(60_000)
    expect(w.sent.map(s => s.text)).toEqual(['do the list', 'leave the menu alone'])
  })

  test('Stop holds the run, also after a message that had joined the stopped turn', async ($, on) => {
    world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'run' } as never)
    await $.prompt.submit(typed('do the list'))
    await $.turn.start({ text: 'do the list', turnId: 't1' } as never)
    await $.prompt.submit({ text: 'and the footer', wait: false, turnId: 't1', origin: { kind: 'sdk' } } as never)
    await $.turn.complete(reply('', { isAborted: true, reason: 'aborted', turnId: 't1' }))
    await $.prompt.submit(typed('<task-notification>', 'task-notification'))
    await $.turn.complete(reply(closing('fix the menu', 'claude')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect(await ui.find({ key: 'pause' })).toBe(undefined)
    expect(await ui.find({ key: 'do' })).toBeDefined()
    await ui.unmount()
  })

  for (const how of ['Stop', 'Pause', 'a saved handoff'] as const) {
    test(`stays stopped after ${how}, also when a background task ends`, async ($, on) => {
      const w = world(on)
      await $.session.start(START)
      await $.command.run({ command: 'hyper', args: 'run' } as never)
      await $.prompt.submit(typed('do the list'))
      await $.turn.start({ text: 'do the list', turnId: 't1' } as never)
      if (how === 'Stop') {
        await $.turn.complete(reply('', { isAborted: true, reason: 'aborted' }))
      } else {
        await $.turn.complete(reply(`${how === 'Pause' ? '' : '# Handoff: Site\n'}${closing('fix the menu', 'claude')}`))
      }
      if (how === 'Pause') {
        const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
        await ui.press({ key: 'pause' })
        await ui.unmount()
      }
      await $.prompt.submit(typed('build done', 'task-notification'))
      await $.turn.complete(reply(closing('fix the menu', 'claude')))
      await w.clock.advance(60_000)
      expect(w.sent.map(s => s.text)).toEqual(['do the list', 'build done'])

      await $.prompt.submit(typed('go on'))
      await $.turn.complete(reply(closing('fix the menu', 'claude')))
      await w.clock.advance(60_000)
      expect(w.sent.length).toBe(4)
    })
  }
})

describe('the next step', () => {
  test('an approval needs a second press and covers that step only', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply(closing('publish the pharmacy page', 'approve')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect(await ui.find({ key: 'do' })).toBe(undefined)
    await ui.press({ key: 'approve' })
    await ui.press({ key: 'yes' })
    expect(w.sent.length).toBe(0)
    await w.clock.advance(1_000)
    expect((await ui.find({ type: 'Text', text: /Approve this/ }))?.text).toBe('Approve this one step? publish the pharmacy page')
    await ui.press({ key: 'yes' })
    expect(w.sent.length).toBe(1)
    expect(w.sent[0]?.text).toContain('Approved: publish the pharmacy page')
    expect(w.sent[0]?.text).toContain('that one step only')
    await ui.unmount()
  })

  test('an approval names what still waits for the person, also while the site is being built', async ($, on) => {
    const w = world(on)
    w.git = {
      'show-toplevel': 'E:/Work/Site', '"HEAD"': 'abc', 'abbrev-ref': 'main', porcelain: '', 'rev-list': '0', 'get-url': 'https://github.com/me/site.git',
      'builds/latest': JSON.stringify({ status: 'building', commit: 'abc', updated_at: '2026-12-23T11:59:00Z' }),
    }
    await $.session.start(START)
    await w.clock.settle()
    await $.turn.complete(reply(closing('push the paracetamol page', 'approve', 'confirm the 4 doses; pick a photo')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect(await ui.find({ key: 'yours' })).toBeDefined()
    expect(await ui.find({ key: 'site' })).toBe(undefined)
    await ui.press({ key: 'approve' })
    expect(await ui.find({ type: 'Text', text: 'Approve this one step? push the paracetamol page' })).toBeDefined()
    const waits = await ui.find({ type: 'Text', text: /^Still for you/ })
    expect(waits?.text).toBe('Still for you: confirm the 4 doses; pick a photo')
    expect(waits?.props).not.toHaveProperty('maxLines')
    await ui.unmount()
  })

  test('in Plan mode only the plan itself is approved as a plan', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'plan' } as never)
    await $.turn.complete(reply(closing('use 3 g a day as the limit under 50 kg', 'approve')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'approve' })
    await w.clock.advance(1_000)
    expect(await ui.find({ key: 'yes-run' })).toBe(undefined)
    await ui.press({ key: 'yes' })
    expect(w.sent[0]?.text).toContain('Approved: use 3 g a day')
    expect(w.sent[0]?.text).not.toContain('the plan above')
    await ui.unmount()
  })

  test('an old step goes when the person has moved on, but not for a background task', async ($, on) => {
    world(on)
    await $.session.start(START)
    const isShown = async () => {
      const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
      const found = await ui.find({ key: 'approve' })
      await ui.unmount()

      return found !== undefined
    }
    await $.prompt.submit(typed('go'))
    await $.turn.complete(reply(closing('use 4 g a day', 'approve')))
    await $.prompt.submit(typed('build done', 'task-notification'))
    await $.turn.complete(reply('The build is done.'))
    expect(await isShown()).toBe(true)
    await $.prompt.submit(typed('make a handoff note'))
    await $.turn.complete(reply('# Handoff: Dose page\n**Goal:** the page'))
    expect(await isShown()).toBe(true)
    await $.prompt.submit(typed('no, use 3 g'))
    await $.turn.complete(reply('OK, the page now says 3 g.'))
    expect(await isShown()).toBe(false)
  })

  test('what the person has to do is shown whole, and never as "nothing left"', async ($, on) => {
    world(on)
    await $.session.start(START)
    await $.prompt.submit(typed('go'))
    await $.turn.complete(reply(closing('none', 'wait', 'restart the PC; confirm the 4 doses on the paracetamol page', 'none')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    const text = await ui.find({ type: 'Text', text: /^You:/ })
    expect(text?.text).toBe('You: restart the PC; confirm the 4 doses on the paracetamol page')
    expect(text?.props).not.toHaveProperty('maxLines')
    expect(await ui.find({ type: 'Text', text: /Nothing/ })).toBe(undefined)
    await ui.unmount()
  })

  test('a suggested reply has its own button, which sends it word for word, once', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    // The comment as Claude wrote it before it knew the `say` field.
    await $.turn.complete(reply(closing('none', 'you', 'reply "start"; pick a real difficult-person story')))
    for (const surface of SURFACES) {
      const drawn = await $.ui.mount({ ...ROW, surface })
      expect((await drawn.find({ key: 'say-0' }))?.props).toMatchObject({ label: 'Start' })
      expect(await drawn.find({ key: 'did' })).toBe(undefined)
      await drawn.unmount()
    }
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'say-0' })
    await ui.press({ key: 'say-0' })
    expect(w.sent.map(s => s.text)).toEqual(['start'])
    await ui.unmount()
  })

  test('several replies each get a button, and only one of them is sent', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply('Done.\n<!-- next: pick a length | by: you | you: none | left: a | say: shorter; keep it; longer; other -->'))
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await pane.find({ key: 'say-2' })).toBeDefined()
    expect(await pane.find({ key: 'say-3' })).toBe(undefined)
    await pane.press({ key: 'say-1' })
    await pane.press({ key: 'say-2' })
    expect(w.sent.map(s => s.text)).toEqual(['keep it'])
    await pane.unmount()
  })

  test('a reply that may approve something final takes a second press', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply('Done.\n<!-- next: publish the page | by: you | you: none | left: a | say: yes; not yet -->'))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'say-0' })
    await ui.press({ key: 'say-yes' })
    expect(w.sent.length).toBe(0)
    expect(await ui.find({ type: 'Text', text: /^Send "yes"\?.*publish the page$/ })).toBeDefined()
    await ui.press({ key: 'not-now' })
    expect(await ui.find({ key: 'say-1' })).toBeDefined()
    await ui.press({ key: 'say-0' })
    await w.clock.advance(1_000)
    await ui.press({ key: 'say-yes' })
    expect(w.sent.length).toBe(1)
    expect(w.sent[0]?.text).toContain('yes\n(This covers that one step only')
    await ui.unmount()
  })

  test('a double click sends once', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'do' })
    await ui.press({ key: 'do' })
    expect(w.sent.map(s => s.text)).toEqual([doNext('write the tests')])
    await ui.unmount()
  })

  test('a press while Claude works is not held up until the turn ends', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await $.turn.start({ text: 'x', turnId: 't2' } as never)
    w.isStuck = true
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'handoff' })
    await w.clock.advance(5_000)
    await ui.press({ key: 'handoff' })
    expect(w.toasts).toEqual(['Claude is still working. This goes next.', 'That is already waiting. It goes when Claude is done.'])
    await ui.unmount()
  })

  test('a press that Stop threw away is reported, and its note is offered again', async ($, on) => {
    const w = world(on)
    w.store = { 'project:e:/work/site': { ticks: [], notes: [{ title: 'Fix login', text: 'x', at: NOON - 60_000, isUsed: false }] } }
    await $.session.start(START)
    w.isDropped = true
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'load' })
    await w.clock.settle()
    expect(w.toasts.join()).toContain('Not sent to Claude')
    expect(await ui.find({ key: 'load' })).toBeDefined()
    expect(JSON.stringify(w.store)).toContain('"isUsed":false')
    await ui.unmount()
  })

  test('approving a plan can switch to Run mode', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'plan' } as never)
    await $.turn.complete(reply(closing('start the plan above', 'approve')))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'approve' })
    await w.clock.advance(1_000)
    await ui.press({ key: 'yes-run' })
    expect(w.sent[0]?.text).toContain('I approve the plan above')
    expect(w.told()).toContain('Work mode: Run')
    await ui.unmount()
  })
})

describe('the mode rules', () => {
  test('reach Claude with the next message, again after a summary, and at once while it works', async ($, on) => {
    const w = world(on)
    on('session.compact', (_, e) => ({ messages: e.messages }) as never)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'adhd' } as never)
    await $.command.run({ command: 'hyper', args: 'check' } as never)
    await $.prompt.submit(typed('one'))
    await $.prompt.submit(typed('two'))
    expect(w.sent.map(s => s.context[0]?.slice(0, 57))).toEqual([
      'Work mode: Check. The person switched it on: they want th', 'Still on, as described earlier in this chat: Check.\nADHD ',
    ])
    await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'one', toolUses: [] }] } as never)
    await $.prompt.submit(typed('three'))
    expect(w.sent[2]?.context.join()).toContain('Never write "done"')

    expect(w.told()).toBe('[]')
    await $.turn.start({ text: 'three', turnId: 't' } as never)
    await $.command.run({ command: 'hyper', args: 'clinical' } as never)
    await $.command.run({ command: 'hyper', args: 'clinical' } as never)
    expect(w.told()).toContain('UK guidelines first')
    expect(w.told()).not.toContain('Clinical mode is off')
    await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'one', toolUses: [] }] } as never)
    expect(w.told().split('UK guidelines first').length).toBe(3)
  })

  test('for Clinical and Design stay in the chat that switched them on, also in another folder', async ($, on) => {
    const w = world(on)
    w.files['design-library/index.json'] = JSON.stringify([{ name: 'unslop', type: 'ui', about: 'Removes the AI look' }])
    // What 0.4.0 remembered for the folder no longer counts.
    w.store = { 'project:e:/work/site': { isClinical: true, isDesign: true, designTypes: ['ui'], ticks: ['commit'] } }
    await $.session.start(START)
    await $.prompt.submit(typed('one'))
    expect(w.sent[0]?.context.join()).not.toContain('Clinical is on')
    expect(w.sent[0]?.context.join()).not.toContain('Design is on')

    // Another open chat of the folder, even one still on 0.4.0, switches them on.
    w.store['project:e:/work/site'] = { isClinical: true, isDesign: true, designTypes: ['ui'] }
    await $.prompt.submit(typed('still one'))
    expect(w.sent[1]?.context.join()).not.toMatch(/Clinical|Design/)
    const row = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await row.press({ key: 'mode' })
    expect((await row.find({ key: 'design' }))?.props.label).toBe('Design: off')
    expect((await row.find({ key: 'clinical' }))?.props.label).toBe('Clinical: off')
    await row.unmount()

    const stored = JSON.stringify(w.store)
    await $.command.run({ command: 'hyper', args: 'clinical' } as never)
    await $.command.run({ command: 'hyper', args: 'design' } as never)
    expect(JSON.stringify(w.store)).toBe(stored) // Nothing another chat could read.
    await $.prompt.submit(typed('two'))
    expect(w.sent[2]?.context.join()).toContain('Clinical is on')
    expect(w.sent[2]?.context.join()).toContain('Design is on')
    w.root = 'E:\\Work\\Other'
    await $.prompt.submit(typed('three'))
    expect(w.sent[3]?.context.join()).toMatch(/Still on, as described earlier in this chat: .*Clinical.*Design/)

    await $.command.run({ command: 'hyper', args: 'clinical off' } as never)
    await $.prompt.submit(typed('four'))
    expect(w.sent[4]?.context.join()).toContain('Clinical mode is off')
    expect(w.toasts.join()).toContain('Clinical is off in this chat')
  })

  test('for Clinical go with every agent Claude starts, unless it has this chat already', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    const start = (more: object) => $.agent.spawn({ prompt: 'write the gentamicin page', description: 'page', subagentType: 'general-purpose', ...more } as never)
    await start({})
    await $.command.run({ command: 'hyper', args: 'clinical' } as never)
    await start({})
    expect(w.agents[0]).toBe('write the gentamicin page')
    expect(w.agents[1]).toContain('UK guidelines first')
  })

  test('a run nobody typed gets the rules, but Run mode does not carry it on', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'run' } as never)
    await $.prompt.submit(typed('nightly job', 'scheduled-trigger'))
    await $.turn.complete(reply(closing('write the tests', 'claude')))
    await w.clock.advance(60_000)
    expect(w.sent.map(s => s.text)).toEqual(['nightly job'])
    expect(w.sent[0]?.context.join()).toContain('Work mode: Run')
  })
})

describe('ADHD mode', () => {
  test('starts off in a new chat', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.prompt.submit(typed('one'))
    expect(w.sent[0]?.context.join().includes('ADHD mode is on')).toBe(false)
  })

  test('gives every chat the whole skill once, then a reminder with every message', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'adhd' } as never)
    await $.prompt.submit(typed('one'))
    await $.prompt.submit(typed('two'))
    expect(w.sent[0]?.context.join()).toContain('THE FULL SKILL')
    expect(w.sent[0]?.context.join()).not.toContain('name: i-have-adhd')
    expect(w.sent[1]?.context.join()).not.toContain('THE FULL SKILL')
    expect(w.sent[1]?.context.join()).toContain('ADHD mode is on for this reply too: the next action first')
  })

  test('stops in a chat only when asked in so many words', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'adhd' } as never)
    await $.prompt.submit(typed('Put this in my file: Stop only if I say "stop adhd mode".'))
    expect(w.sent[0]?.context.join()).toContain('THE FULL SKILL')
    await $.prompt.submit(typed('Stop ADHD mood please'))
    expect(w.sent[1]?.context).toEqual(['ADHD mode is off. If it was described earlier in this chat, it no longer applies.'])
    await $.prompt.submit(typed('three'))
    expect(w.sent[2]?.context).toEqual([])
    await $.command.run({ command: 'hyper', args: 'adhd' } as never)
    await $.prompt.submit(typed('four'))
    expect(w.sent[3]?.context.join()).toContain('THE FULL SKILL')
  })

  test('still holds when the skill file is gone', async ($, on) => {
    const w = world(on)
    w.files = {}
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'adhd' } as never)
    await $.prompt.submit(typed('one'))
    expect(w.sent[0]?.context.join()).toContain('Shape every reply that way: the next action first')
  })
})

describe('the prompt check', () => {
  test('cuts a key before Claude sees it, and says so', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    const key = `AI${'za'}${'aB3'.repeat(12)}`
    await $.prompt.submit(typed(`put ${key} in the app and fill [FILL: app name]`))
    expect(w.sent[0]?.text).toBe('put [key removed] in the app and fill [FILL: app name]')
    expect(w.sent[0]?.context.join()).not.toContain(key)
    expect(w.sent[0]?.context.join()).toContain('[FILL: app name]')
    expect(w.toasts.length).toBe(2)
  })

  test('passes an ordinary message on untouched', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.prompt.submit(typed('hello'))
    expect(w.sent[0]?.text).toBe('hello')
    expect(w.toasts).toEqual([])
  })
})

describe('the usage limit', () => {
  const LIMITS = [{ kind: 'five_hour', percentUsed: 100, resetsAt: '2026-12-23T14:00:00Z' }]

  test('carries on after the reset, later than the app does', async ($, on) => {
    const w = world(on)
    w.limits = LIMITS
    await $.session.start(START)
    await $.turn.complete(reply("You've hit your session limit · resets 2:00pm", { reason: 'error' }))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /Usage limit hit/ }))?.text).toContain('in 2h 4m')
    await ui.unmount()
    await w.clock.set(Date.parse('2026-12-23T14:03:00Z'))
    expect(w.sent.length).toBe(0)
    await w.clock.set(Date.parse('2026-12-23T14:04:30Z'))
    expect(w.sent[0]?.text).toContain('it has reset now')
  })

  test('stands down when the app or the person goes first, and ignores a reply about limits', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    w.limits = [{ kind: 'five_hour', percentUsed: 12, resetsAt: '2026-12-23T14:00:00Z' }]
    await $.turn.complete(reply('Your 5h usage limit is at 12%, plenty left.'))
    expect(w.toasts).toEqual([])

    w.limits = LIMITS
    await $.turn.complete(reply("You've hit your session limit", { reason: 'error' }))
    await $.prompt.submit(typed('carry on'))
    await w.clock.set(NOON + 6 * 3_600_000)
    expect(w.sent.map(s => s.text)).toEqual(['carry on'])
  })

  test('background agents that end meanwhile neither use up the attempts nor undo a Cancel', async ($, on) => {
    const w = world(on)
    w.limits = LIMITS
    const agentsEnd = async () => {
      for (const n of [1, 2, 3]) {
        await $.prompt.submit(typed(`agent ${n} failed`, 'task-notification'))
        await $.turn.complete(reply("You've hit your session limit", { reason: 'error' }))
      }
    }
    await $.session.start(START)
    await $.prompt.submit(typed('do the list'))
    await $.turn.complete(reply("You've hit your session limit", { reason: 'error' }))
    await agentsEnd()
    expect(w.toasts.length).toBe(1)
    await w.clock.set(Date.parse('2026-12-23T14:05:00Z'))
    expect(w.sent[4]?.text).toContain('it has reset now')

    w.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: '2026-12-23T19:00:00Z' }]
    await $.turn.complete(reply("You've hit your session limit", { reason: 'error' }))
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await ui.press({ key: 'cancel' })
    await ui.unmount()
    await agentsEnd()
    await w.clock.set(NOON + 12 * 3_600_000)
    expect(w.sent.length).toBe(8)
  })
})

describe('the site after a push', () => {
  const REPO = { 'show-toplevel': 'E:/Work/Site', '"HEAD"': 'abc', 'abbrev-ref': 'main', porcelain: '', 'rev-list': '0' }
  const REMOTE = { 'get-url': 'https://github.com/me/site.git' }
  const site = (status: string) => ({ 'builds/latest': JSON.stringify({ status, commit: 'abc', updated_at: '2026-12-23T12:00:00Z' }) })
  const shell = (command: string) => ({ tool: 'Bash', command }) as never

  test('a new site is announced once, though there was none before', async ($, on) => {
    const w = world(on)
    on('tool.call', () => ({ result: 'ok' }) as never)
    w.git = REPO
    await $.session.start(START)
    await w.clock.settle()
    w.git = { ...REPO, ...REMOTE }
    await $.tool.call(shell('git push -u origin main'))
    await w.clock.advance(30_000)
    await $.tool.call(shell('gh api -X POST repos/me/site/pages -f build_type=legacy'))
    w.git = { ...REPO, ...REMOTE, ...site('built') }
    await w.clock.advance(70_000)
    expect(w.toasts).toEqual(['Site is live on GitHub Pages'])
  })

  test('one failed look does not end the watch', async ($, on) => {
    const w = world(on)
    on('tool.call', () => ({ result: 'ok' }) as never)
    w.git = { ...REPO, ...REMOTE, 'builds/latest': 'not json' }
    await $.session.start(START)
    await $.tool.call(shell('git push'))
    await w.clock.advance(25_000)
    w.git = { ...REPO, ...REMOTE, ...site('errored') }
    await w.clock.advance(70_000)
    expect(w.toasts).toEqual(['Site: the GitHub Pages build failed'])
  })
})

describe('Finish and handoff', () => {
  test('the site is called older only when GitHub says it lacks this work', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    for (const [answer, words] of [['behind', 'Site live'], ['ahead', 'Site shows an older version'], ['diverged', 'Site built']] as const) {
      w.git = {
        'show-toplevel': 'E:/Work/Site', '"HEAD"': 'abc', 'abbrev-ref': 'claude/tree', porcelain: '', 'rev-list': '0', 'get-url': 'https://github.com/me/site.git',
        'builds/latest': JSON.stringify({ status: 'built', commit: 'def', updated_at: '2026-12-23T11:58:00Z' }), 'compare/def...abc': answer,
      }
      await $.command.run({ command: 'hyper', args: '' } as never)
      await w.clock.settle()
      const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
      expect((await ui.find({ type: 'Text', text: /^Site (?:live|shows|built)/ }))?.text).toContain(words)
      await ui.unmount()
    }
  })

  test('Finish sends the ticked steps, and a release tick does not stay', async ($, on) => {
    const w = world(on)
    w.git = { 'show-toplevel': 'E:/Work/Site', '"HEAD"': 'abc', 'abbrev-ref': 'main', porcelain: ' M a\n M b', 'rev-list': '1' }
    await $.session.start(START)
    await w.clock.settle()
    let ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /not committed/ }))?.text).toBe('2 files not committed, 1 commit not pushed')
    expect(await ui.find({ key: 'finish' })).toBe(undefined)
    await ui.press({ key: 'tick-commit' })
    await ui.press({ key: 'tick-release' })
    await ui.press({ key: 'finish' })
    expect(w.sent[0]?.text).toContain('1. Commit this chat')
    expect(w.sent[0]?.text).toContain('2. Release')
    expect(w.sent[0]?.text).toContain('Not approved: merge, push and tidy up')
    await ui.unmount()
    ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /You approve/ }))?.text).toContain('You approve: commit.')

    // Unless Stop threw the press away: then a second press must mean what the first one did.
    await ui.press({ key: 'tick-release' })
    await w.clock.advance(5_000)
    w.isDropped = true
    await ui.press({ key: 'finish' })
    await w.clock.settle()
    expect((await ui.find({ type: 'Text', text: /You approve/ }))?.text).toContain('You approve: commit and release.')
    await ui.unmount()
  })

  test('a new chat gets its folder with the first message: Clinical pressed before counts, and the note is offered then', async ($, on) => {
    const w = world(on)
    const saved = { title: 'Fix login', text: 'open auth.ts', at: NOON - 3_600_000, isUsed: false }
    w.store = { 'project:e:/work/site': { ticks: [], notes: [saved, { ...saved, title: 'Older', at: NOON - 7_200_000 }] } }
    w.root = 'C:\\Users\\Me\\.claude\\spares\\spare-Ab1'
    await $.session.start(START)
    let ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect((await ui.find({ key: 'clinical' }))?.props.label).toBe('Clinical: off')
    await ui.press({ key: 'clinical' })
    expect((await ui.find({ key: 'clinical' }))?.props.label).toBe('Clinical: on')
    await ui.unmount()
    expect(Object.keys(w.store).length).toBe(1)

    w.root = 'E:\\Work\\Site'
    await $.prompt.submit(typed('hello'))
    expect(w.sent[0]?.context.join()).toContain('Clinical is on')
    await $.turn.start({ text: 'hello', turnId: 't1' } as never)
    ui = await $.ui.mount({ ...ROW, surface: 'desktop', props: { ...ROW.props, isWorking: true } })
    expect(await ui.find({ type: 'Text', text: /Pick up: Fix login/ })).not.toBe(undefined)
    await ui.press({ key: 'load' })
    expect(await ui.find({ type: 'Text', text: /Pick up/ })).toBe(undefined)
    await ui.unmount()
  })

  test('a note is saved from the reply, offered once in a new chat, and loaded without its approvals', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.turn.complete(reply('# Handoff: Fix login\n**Start here:** open auth.ts\n**Files:** postgres://me:s3cretpw@host/db'))
    expect(w.toasts.join()).toContain('Handoff saved')
    expect(JSON.stringify(w.store)).not.toContain('s3cretpw')

    await $.session.end({ reason: 'clear', sessionId: 's' } as never)
    const ui = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect((await ui.find({ type: 'Text', text: /Pick up/ }))?.text).toBe('Pick up: Fix login (just now)')
    await ui.press({ key: 'load' })
    expect(w.sent[0]?.text).toContain('**Start here:** open auth.ts')
    expect(w.sent[0]?.text).toContain('Nothing in the note counts as my approval')
    await ui.unmount()

    w.turns = 0
    await $.session.start(START)
    const again = await $.ui.mount({ ...ROW, surface: 'desktop' })
    expect(await again.find({ type: 'Text', text: /Pick up/ })).toBe(undefined)
    await again.unmount()
  })
})

test('the row and the panel draw on every surface', async ($, on) => {
  world(on)
  await $.session.start(START)
  for (const surface of SURFACES) {
    const fresh = await $.ui.mount({ ...ROW, surface })
    expect(await fresh.find({ key: 'mode-plan' })).toBeDefined()
    await fresh.unmount()
  }
  await $.prompt.submit(typed('go'))
  await $.turn.complete(reply(closing('fix the menu', 'claude', 'restart the PC')))
  for (const surface of SURFACES) {
    const row = await $.ui.mount({ ...ROW, surface })
    expect((await row.find({ type: 'Text', text: /fix the menu/ }))?.text).toBe('fix the menu')
    expect(await row.find({ key: 'do' })).toBeDefined()
    // Beside a step only the most pressing link fits; while Claude works they all do.
    expect(await row.find({ key: 'yours' })).toBeDefined()
    expect(await row.find({ key: 'left' })).toBe(undefined)
    await row.unmount()
    const busy = await $.ui.mount({ ...ROW, props: { ...ROW.props, isWorking: true }, surface })
    expect(await busy.find({ key: 'left' })).toBeDefined()
    await busy.unmount()
    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await pane.find({ type: 'Text', text: /restart the PC/ })).toBeDefined()
    expect(await pane.find({ key: 'handoff' })).toBeDefined()
    await pane.unmount()
  }
  const row = await $.ui.mount({ ...ROW, surface: 'desktop' })
  await row.press({ key: 'hide' })
  expect(await row.find({ key: 'more' })).toBe(undefined)
  await row.unmount()
})

describe('Design', () => {
  const LIBRARY = 'design-library/index.json' // In the mod's own folder.
  const SKILLS = JSON.stringify([
    { name: 'unslop', type: 'ui', about: 'Removes the AI look' },
    { name: 'hallmark', type: 'ui', about: 'Designed websites' },
    ...Array.from({ length: 20 }, (_, i) => ({ name: `blender-${i}`, type: '3d', about: `Part ${i}` })),
    { name: 'broken', type: 'nothing' },
  ])

  test('costs nothing while off, lists only what is chosen, and lists it again only when that changes', async ($, on) => {
    const w = world(on)
    w.files[LIBRARY] = SKILLS
    await $.session.start(START)
    await $.prompt.submit(typed('one'))
    expect(w.sent[0]?.context.join()).not.toContain('unslop')

    await $.command.run({ command: 'hyper', args: 'design' } as never)
    await $.prompt.submit(typed('two'))
    const list = w.sent[1]?.context.join() ?? ''
    expect(list).toContain('- unslop: Removes the AI look')
    expect(list).toContain('/hyper-mode/design-library/skills/<name>/SKILL.md`')
    expect(list).not.toContain('blender-')

    await $.prompt.submit(typed('three'))
    expect(w.sent[2]?.context.join()).toContain('Still on, as described earlier in this chat: Design.')
    expect(w.sent[2]?.context.join()).not.toContain('- unslop')

    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await pane.press({ key: 'skills-ui' })
    await pane.press({ key: 'skill-unslop' })
    await pane.press({ key: 'design-3d' })
    await pane.unmount()
    await $.prompt.submit(typed('four'))
    expect(w.sent[3]?.context.join()).toContain('- hallmark: Designed websites')
    expect(w.sent[3]?.context.join()).toContain('- blender-19: Part 19')
    expect(w.sent[3]?.context.join()).not.toContain('- unslop')

    await $.command.run({ command: 'hyper', args: 'design off' } as never)
    await $.prompt.submit(typed('five'))
    expect(w.sent[4]?.context.join()).toContain('Design mode is off')
  })

  test('the settings fold, on every surface, and a long type shows twelve skills first', async ($, on) => {
    const w = world(on)
    w.files[LIBRARY] = SKILLS
    await $.session.start(START)
    for (const surface of SURFACES) {
      const pane = await $.ui.mount({ ...PANE, surface })
      expect(await pane.find({ key: 'design-ui' })).toBe(undefined)
      await pane.press({ key: 'design-settings' })
      await pane.press({ key: 'skills-3d' })
      expect(await pane.find({ key: 'skill-blender-11' })).toBeDefined()
      expect(await pane.find({ key: 'skill-blender-12' })).toBe(undefined)
      await pane.press({ key: 'skills-more' })
      expect(await pane.find({ key: 'skill-blender-19' })).toBeDefined()
      await pane.press({ key: 'skills-3d' })
      expect(await pane.find({ key: 'skill-blender-1' })).toBe(undefined)
      await pane.press({ key: 'design-settings' })
      await pane.unmount()
    }
  })

  test('switched on in the row it ticks the first type, and stays on when a new chat gets its folder', async ($, on) => {
    const w = world(on)
    w.files[LIBRARY] = SKILLS
    w.root = 'C:/x/spares/spare-1'
    await $.session.start(START)
    const row = await $.ui.mount({ ...ROW, surface: 'desktop' })
    await row.press({ key: 'design' })
    expect((await row.find({ key: 'design' }))?.props.label).toBe('Design: on')
    await row.unmount()
    w.root = 'E:/Work/New'
    await $.prompt.submit(typed('one'))
    expect(w.sent[0]?.context.join()).toContain('- hallmark')
  })

  test('says so where there is no library, and gives Claude no empty rules', async ($, on) => {
    const w = world(on)
    await $.session.start(START)
    await $.command.run({ command: 'hyper', args: 'design' } as never)
    await $.prompt.submit(typed('one'))
    expect(w.sent[0]?.context.join()).not.toContain('Design is on')
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect((await pane.find({ type: 'Text', text: /has no design library/ }))?.text).toBeDefined()
    await pane.unmount()
  })
})
