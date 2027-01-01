import { describe, expect, test } from 'claude-code/testing'

import { needsSecondPress, parseCard, parseNote, repliesOf, withoutCard } from '../hooks/card'
import { cutKeys, findBlanks } from '../hooks/guard'
import { withNote } from '../hooks/state'
import { finishText, inForce, modeName, rulesOf, stillOn } from '../hooks/text'

const footer = (next: string, by: string) => `Reply.\n<!-- next: ${next} | by: ${by} | you: none | left: a; b -->`

describe('the closing comment', () => {
  test('is read with and without who moves next', () => {
    expect(parseCard(footer('run the tests', 'claude'))).toEqual({ next: 'run the tests', by: 'claude', you: [], left: ['a', 'b'] })
    expect(parseCard('x <!-- next: fix the menu | you: restart the PC | left: none -->')).toEqual({
      next: 'fix the menu', by: 'approve', you: ['restart the PC'], left: [],
    })
    expect(parseCard('no comment here')).toBe(null)
    expect(parseCard('Like this:\n```html\n<!-- next: rename the files | by: claude | you: none | left: none -->\n```\nThat is all.')).toBe(null)
  })

  test('is left out of the reply on screen, and nothing else is', () => {
    expect(withoutCard(footer('fix `menu.ts`', 'claude'))).toBe('Reply.\n')
    expect(parseCard(footer('fix `menu.ts`', 'claude'))?.next).toBe('fix `menu.ts`')
    for (const typing of ['<!--', '<!-- next', '<!-- next: fix the `menu', '<!-- next: fix the menu | by: claude | you: none | left: a; b --']) {
      expect(withoutCard(`Reply.\n${typing}`)).toBe('Reply.\n')
    }
    for (const kept of [
      'Nothing to hide.', 'The `<!-- next: x | by: claude | you: none | left: none -->` note.', 'A <!-- comment --> of another kind.',
      'Like this:\n```html\n<!-- next: rename the files | by: claude | you: none | left: none -->\n```\nThat is all.',
    ]) {
      expect(withoutCard(kept)).toBe(kept)
      expect(parseCard(kept)).toBe(null)
    }
  })

  test('never leaves a step that cannot be undone as "Do it"', () => {
    for (const next of [
      'push the branch', 'commit and push', 'commit & push to main', 'commit/push the branch', 'run git push', 'force-push the branch', 'now push it',
      'squash-merge PR #12', 'merge fix/menu into main', 'open the PR', 'cut release v1.4', 'update the live site', 'go live with the pharmacy page',
      'rebuild and redeploy', 'republish the page', 'email the summary to the ward', 'reply to the ward', 'skim each draft, then send them',
      'delete the old copies', 'finish by deleting the backup', 'remove the old worktrees', 'clean up merged branches', 'test it, then publish',
      'renew the domain', 'turn on the paid tier', 'set the paracetamol ceiling to 4 g', 'confirm the gentamicin dose', 'create nine lists on GitHub',
    ]) {
      expect(`${next}: ${parseCard(footer(next, 'claude'))?.by}`).toBe(`${next}: approve`)
    }
    for (const next of [
      'fix the email form', 'write the post-op page', 'remove unused imports', 'check the push button', 'read the release notes', 'check the live site',
      'write the "when to order a CT head" section', 'add a button to send feedback', 'fix the menu and push button colours', 'draft the reply to send later',
      'merge the two dose tables into one', 'push notifications: fix the icon', 'sort by date, order by title', 'commit the menu fix', 'confirm the app opens',
    ]) {
      expect(`${next}: ${parseCard(footer(next, 'claude'))?.by}`).toBe(`${next}: claude`)
    }
  })

  test('asks first for a step that waits for a yes, or an owner it does not know', () => {
    for (const next of ['set the two secrets once approved', 'commit the fix when asked', 'add the long tour if wanted', "start slice one after the owner's go"]) {
      expect(parseCard(footer(next, 'claude'))?.by).toBe('approve')
    }
    for (const by of ['the person', 'your approval', 'claude, once you approve']) {
      expect(parseCard(footer('write the tests', by))?.by).toBe('approve')
    }
    for (const next of ['confirm the app opens once it is installed', 'run the test if the build passes', 'check the page after the build']) {
      expect(parseCard(footer(next, 'claude'))?.by).toBe('claude')
    }
  })

  test('offers no button when nothing is left for Claude', () => {
    for (const next of ['none', 'nothing', 'wait for your answer', 'your decision on colours']) {
      expect(parseCard(`<!-- next: ${next} | you: none | left: none -->`)?.by).toBe('wait')
    }
    expect(parseCard(footer('wait for the tests to finish', 'claude'))?.by).toBe('wait')
  })

  test('makes it the person\'s move when only they have something left', () => {
    for (const [next, by] of [['none', 'wait'], ['none', 'claude'], ['none, all pages are written', 'wait']]) {
      expect(parseCard(`<!-- next: ${next} | by: ${by} | you: confirm the 4 doses | left: none -->`)?.by).toBe('you')
    }
  })
})

const yours = (you: string, say = '', next = 'none', by = 'you') =>
  parseCard(`Reply.\n<!-- next: ${next} | by: ${by} | you: ${you} | left: none${say && ` | say: ${say}`} -->`)!

test('the replies to offer come from the comment, or from what it quotes', () => {
  expect(repliesOf(yours('none', '"start"; no; start', 'pick one'))).toEqual(['start', 'no'])
  expect(repliesOf(yours('none', 'start', 'none', 'wait'))).toEqual(['start'])
  expect(repliesOf(yours('none', 'none', 'upload the file'))).toEqual([])
  expect(repliesOf(yours('none', 'x'.repeat(41), 'pick one'))).toEqual([])
  expect(repliesOf(yours('none', 'yes', 'publish it', 'approve'))).toEqual([])
  for (const [you, found] of [
    ['reply "start"; pick a story', ['start']], ['Reply with “A” or “B”', ['A', 'B']], ['reply "yes" to publish the page', ['yes']],
    ['upload the file, then test it', []], ['reply "thanks" to the ward', []], ['ask them to reply "yes"', []], ['paste the test message', []],
  ] as const) {
    expect(`${you}: ${repliesOf(yours(you))}`).toBe(`${you}: ${found}`)
  }
})

test('a reply asks for a second press only when it may approve something final', () => {
  const asks = (reply: string, next: string, you = 'none') => needsSecondPress(reply, yours(you, reply, next))
  for (const [reply, next] of [
    ['yes', 'publish the page'], ['yes, publish it', 'pick one'], ['yes publish it', 'pick one'], ['delete them', 'choose'], ['go ahead', 'commit and push'],
    ['yes', 'reply "yes" to publish the page'], ['option A', 'delete the old copies'], ['4 g', 'pick the ceiling'],
  ] as const) {
    expect(`${reply}/${next}: ${asks(reply, next)}`).toBe(`${reply}/${next}: true`)
  }
  for (const [reply, next] of [
    ['start', 'reply "start"'], ['start', 'none'], ['shorter', 'pick a length'], ['no', 'publish the page'], ['not yet', 'push it'], ['start', 'send me the story here'],
  ] as const) {
    expect(`${reply}/${next}: ${asks(reply, next)}`).toBe(`${reply}/${next}: false`)
  }
})

test('a handoff note is kept from its heading on, without the closing comment', () => {
  expect(parseNote(`Here it is.\n\n# Handoff: Fix login\n**Goal:** x\n\n${'<!-- next: none | by: wait | you: none | left: none -->'}`)).toEqual({
    title: 'Fix login', text: '# Handoff: Fix login\n**Goal:** x',
  })
  expect(parseNote('A plain answer about handoffs.')).toBe(null)
  expect(parseNote('It has this shape:\n```\n# Handoff: <short title>\n**Goal:** ...\n```')).toBe(null)
})

test('a handoff note nobody loaded outlives five that were', () => {
  let notes = withNote([], { title: 'Waiting', text: 'w', at: 0, isUsed: false })
  for (let i = 1; i <= 5; i += 1) {
    notes = withNote(notes, { title: `Loaded ${i}`, text: 'x', at: i, isUsed: true })
  }
  expect(notes.map(n => n.title)).toEqual(['Waiting', 'Loaded 5', 'Loaded 4', 'Loaded 3', 'Loaded 2'])
})

describe('the prompt check', () => {
  const x = (n: number) => 'aB3'.repeat(n)

  test('cuts keys and passwords, and only those', () => {
    const secrets = [
      `AI${'za'}${x(12)}`, `A${'Q.'}${x(15)}`, `sk${'-ant-'}${x(12)}`, `gh${'p_'}${x(12)}`, `xo${'xb-'}${x(6)}`, `AK${'IA'}${'A1'.repeat(8)}`,
      `ey${'J'}${x(6)}.ey${'J'}${x(6)}.${x(6)}`,
    ]
    for (const secret of secrets) {
      expect(cutKeys(`use ${secret} please`)).toEqual({ text: 'use [key removed] please', count: 1 })
    }
    expect(cutKeys('my password is hunter22! ok').text).toBe('my password is [password removed] ok')
    expect(cutKeys('passcode: 48291357').text).toBe('passcode: [password removed]')
    expect(cutKeys('postgres://me:s3cretpw@host/db').text).toBe('postgres://me:[password removed]@host/db')
    for (const [before, secret] of [
      ['DB_PASSWORD=', 'Sup3rSecret99'], ['SMTP_PASS=', 'k8Jw2pLq91'], ['JWT_SECRET=', x(8)], ['ELEVENLABS_API_KEY=', '3f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c'],
      ['"client_secret": "', x(8)], ['the password is: ', 'Winter2026!'], ['Test the login, user drx password: ', 'Winter2026!'], ['the app PIN is ', '482913'],
      ['user admin, pass: ', 'Hunter22!'], ['pw=', 'k8Jw2pLq91'], ['passcode: ', '482-913'], ['Authorization: Bearer ', x(10)], ['curl -u admin:', 'Sup3rSecret99'], ['redis://:', 's3cretpw'],
    ] as const) {
      expect(cutKeys(`${before}${secret}${before.startsWith('redis') ? '@host:6379' : ''}`)).toEqual({
        text: `${before}[password removed]${before.startsWith('redis') ? '@host:6379' : ''}`, count: 1,
      })
    }
  })

  test('leaves ordinary text, code and test logins alone', () => {
    for (const text of [
      'add a password field to the login page', 'password: string', 'const pwd = process.env.DB_PASS1', 'the password is wrong again',
      'test login: a@b.c password: Passw0rd9', 'E:/Work/My-Shop-App/src/index-3f9a8b7c6d5e.js', 'https://example.com/a/b?c=1',
      'commit 3f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a', 'dose 1.5 mg/kg q8h, max 4 g in 24 h', 'pwd: E:/Work/My-Shop-App/v2',
      'the password is 12-character minimum', 'password: hashPassword1(input)', 'max_tokens: 4096', 'sk-learn-style-pipeline-of-steps', 'PIN: 2019 review',
      'Pass: 60-69%, Merit: 70-79%', 'pass=120/150', 'PW: 120-200', 'PW: 60–120µs', 'PWd: 11.2mm', 'http://localhost:3000/@fs/x', 'password = "changeme123"', 'token: process.env.API_TOKEN_2',
    ]) {
      expect(cutKeys(text)).toEqual({ text, count: 0 })
    }
  })

  test('finds blanks that were never filled in', () => {
    expect(findBlanks('Use [FILL: sheet name] and [FILL: sheet name], then [Insert any existing code here].')).toEqual([
      '[FILL: sheet name]', '[Insert any existing code here]',
    ])
    expect(findBlanks('a[0], [x], {{ user.name }}, <input>, [link](https://a.b), press [Enter], [Paste], [Your answer: B]')).toEqual([])
  })
})

test('the modes add up, and ADHD is on without being named', () => {
  expect(inForce('off', false, true)).toEqual(['adhd'])
  expect(inForce('run', true, true)).toEqual(['run', 'clinical', 'adhd'])
  expect(modeName('run', true)).toBe('Run + Clinical')
  expect(modeName('off', false)).toBe('')
  expect(stillOn(['run', 'clinical'])).toBe('Still on, as described earlier in this chat: Run + Clinical.')
  expect(stillOn(['adhd'])).toContain('Never cut safety warnings, contraindications or dose limits')
  expect(rulesOf('adhd', '')).toContain('the next action first')
})

test('the ADHD note holds every rule the person chose, in full and as a reminder', () => {
  for (const note of [rulesOf('adhd', ''), rulesOf('adhd', 'SKILL'), stillOn(['adhd'])]) {
    for (const rule of [
      'the next action first (a plain yes/no question may be answered first), numbered steps, no tangents, lists of 5 items or fewer, one clear next action at the end.',
      'say where we are ("Step 3 of 5 done") and what comes next, unless the app shows a task list.',
      'time estimates in concrete units, only with a basis for them.', 'what now works and how to see it.', 'the cause, then the fix.',
      'No openers or sign-offs.', 'Asked to "explain" or "walk me through", explain in full.',
      'If rules clash, the first sentence and proof before "done" win.', 'Never cut safety warnings, contraindications or dose limits.',
    ]) {
      expect(note).toContain(rule)
    }
  }
})

test('Finish approves the ticked steps and names the others as not approved', () => {
  const text = finishText(['push', 'commit'], false)
  expect(text.indexOf('Commit this')).toBeLessThan(text.indexOf('Push the main'))
  expect(text).toContain('Not approved: merge, release and tidy up.')
  expect(text).not.toContain('Release: tag')
  expect(text).toContain('holds work this chat did not make, list it and ask me first')
  expect(text).not.toContain('Clinical')
  expect(finishText(['commit', 'merge', 'push', 'release', 'tidy'], true)).not.toContain('Not approved')
  expect(finishText(['push'], true)).toContain('still marked "to confirm"')
  expect(finishText(['commit'], true)).not.toContain('Clinical')
})
