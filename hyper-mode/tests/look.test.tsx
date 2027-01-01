import { describe, expect, test } from 'claude-code/testing'

import { CURRENT, LOOKS } from '../hooks/looks'
import { closing, PANE, reply, ROW, START, SURFACES, world } from './world'
import { arrange, dress, PANEL_PARTS, ROW_PARTS, roomFor, spotsOf } from '../hooks/skin'

// Stands in for the surface's elements: each answers what it was given.
const make = (type: string) => (props: object) => ({ type, ...props }) as never
const onPress = () => undefined
const kit = { Box: make('Box'), Text: make('Text'), Button: make('Button') } as never
type Drawn = { type: string; label?: string; plain?: boolean; children?: unknown; key?: string }

describe('a look', () => {
  test('orders and hides parts, and never the mode or what waits for a yes', () => {
    expect(arrange(ROW_PARTS, ['hide', 'mode', 'hide'], ['links', 'step', 'moves'])).toEqual(['hide', 'mode', 'step', 'moves', 'more'])
    expect(arrange(PANEL_PARTS, ['finish'], ['usage', 'next', 'you', 'mode'])).toEqual(['finish', 'mode', 'design', 'next', 'you', 'left', 'publish', 'handoff'])
    expect(arrange(ROW_PARTS, ['gone' as never])).toEqual([...ROW_PARTS])
  })

  test('puts a part at its own spot only on a desktop wide enough for it', () => {
    const at = { mode: { x: 50, y: 1, w: 12, h: 2 } }
    expect(spotsOf(at, ROW_PARTS, 'desktop', 62)).toEqual([['mode', at.mode]])
    expect(roomFor([['mode', at.mode]])).toEqual({ alignItems: 'flex-start', minHeight: 3 })
    expect(spotsOf(at, ROW_PARTS, 'desktop', 61)).toEqual([])
    expect(spotsOf(at, ROW_PARTS, 'terminal', 200)).toEqual([])
    expect(spotsOf<'mode' | 'step'>(at, ['step'], 'desktop', 200)).toEqual([])
    expect(roomFor([])).toEqual({})
  })

  test('changes the mod\'s own words, and never a reply or a card', () => {
    const { word, kit: { Button } } = dress(kit, { words: { Clinical: 'Ward', Run: 'Go', Save: 'Keep', constructor: '' } }, 'terminal')
    expect(word('Run + Clinical')).toBe('Go + Ward')
    expect(word('Clinical: on')).toBe('Ward: on')
    expect(word('constructor')).toBe('constructor')
    expect((Button({ label: 'Save', onPress }) as never as Drawn)).toEqual({ type: 'Button', key: 'Save', label: 'Keep', onPress } as never)
    expect((Button({ key: 'say-0', label: 'Save', onPress }) as never as Drawn).label).toBe('Save')
  })

  test('redraws buttons on the desktop alone, and leaves the terminal its colors', () => {
    const look = { parts: { main: { background: '#c6f536', color: '#101312' }, hint: { color: 'text' } } }
    const on = (surface: 'desktop' | 'mobile') => dress(kit, look, surface).kit.Button({ key: 'do', label: 'Do it', variant: 'primary', onPress }) as never as Drawn
    expect(on('desktop').plain).toBe(true)
    expect(on('desktop').label).toBe('Do it')
    expect(on('mobile').plain).toBeUndefined()
    const plain = (children?: unknown) => dress(kit, { parts: { link: { color: 'text' } } }, 'desktop').kit.Button({ key: 'more', label: 'Open', plain: true, onPress, children } as never) as never as Drawn
    expect(plain('⋯').children).toEqual([{ type: 'Text', color: 'text', children: ['⋯'] }])
    expect(plain(make('Text')({})).children).toEqual(make('Text')({}))
    expect(dress(kit, look, 'terminal').text('hint', true)).toEqual({ dimColor: true })
    expect(dress(kit, look, 'desktop').text('hint', true)).toEqual({ color: 'text' })
  })
})

test('every saved look draws a row and a panel the surfaces accept, with the step and its button in them', async ($, on) => {
  expect(Object.hasOwn(LOOKS, CURRENT)).toBe(true)
  const w = world(on)
  for (const name of Object.keys(LOOKS)) {
    w.store.look = { name, over: CURRENT }
    await $.session.start(START)
    await $.turn.complete(reply(closing('fix the menu', 'claude', 'call the bank')))
    for (const surface of SURFACES) {
      const row = await $.ui.mount({ ...ROW, surface })
      expect((await row.find({ type: 'Text', text: /fix the menu/ }))?.text).toContain('fix the menu')
      expect(await row.find({ key: 'do' })).toBeDefined()
      expect(await row.find({ key: 'mode' })).toBeDefined()
      await row.unmount()
      const pane = await $.ui.mount({ ...PANE, surface })
      const mine = await pane.find({ type: 'Text', text: /call the bank/ })
      expect(mine?.text).toContain('call the bank')
      const body = surface === 'terminal' ? undefined : LOOKS[name]?.parts?.body?.color
      expect((mine?.props as { color?: string } | undefined)?.color).toBe(body) // a dark panel stays readable in a light window
      expect(await pane.find({ key: 'mode-run' })).toBeDefined()
      await pane.unmount()
    }
    await $.session.end({ sessionId: 's' } as never)
  }
})
