import type { BoxProps, ButtonProps, EngineInterface, RenderSurface, TextProps } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { Look, LookChoice, LookPart, LookSpot, LookStyle, PanelPart, RowPart } from '../types'
import { CURRENT, LOOKS } from './looks'
import type { Kit } from './row'

export const ROW_PARTS: readonly RowPart[] = ['mode', 'step', 'moves', 'links', 'more', 'hide']
export const PANEL_PARTS: readonly PanelPart[] = ['mode', 'design', 'next', 'you', 'left', 'usage', 'publish', 'finish', 'handoff']

/** What a look may never hide: the mode in force, and what waits for a yes. */
const ALWAYS_SHOWN = new Set<string>(['mode', 'step', 'moves', 'next', 'you'])

const NO_CHOICE: LookChoice = { name: '', over: '' }
const choice = atom({ plugin: 'hyper-mode', key: 'look' } as const, NO_CHOICE, { shape: 'look-1' })

/** A look picked in a chat counts until the workshop picks another one. */
export const nameOf = ({ name, over }: LookChoice): string => (over === CURRENT && Object.hasOwn(LOOKS, name) ? name : CURRENT)

export async function lookName($: EngineInterface): Promise<string> {
  return nameOf(await read($, choice))
}

export async function loadLook($: EngineInterface) {
  const stored = (await $.store.get('look')) as Partial<LookChoice> | undefined
  await update($, choice, () => ({ ...NO_CHOICE, ...stored }))
}

export async function wearLook($: EngineInterface, name: string) {
  const made: LookChoice = { name, over: CURRENT }
  await $.store.set('look', made)
  await update($, choice, () => made)
}

/** The parts in the look's order. One the look does not know yet keeps its usual place at the end. */
export function arrange<P extends string>(all: readonly P[], order: readonly P[] = [], hidden: readonly P[] = []): P[] {
  const known = order.filter((part, i) => all.includes(part) && order.indexOf(part) === i)

  return [...known, ...all.filter(part => !known.includes(part))].filter(part => ALWAYS_SHOWN.has(part) || !hidden.includes(part))
}

/** The parts to draw at a spot of their own; none where the window is too narrow for every one of them, so nothing is cut off. */
export function spotsOf<P extends string>(at: Partial<Record<P, LookSpot>> | undefined, shown: readonly P[], surface: RenderSurface, columns: number): [P, LookSpot][] {
  const spots = shown.flatMap(part => (at?.[part] ? [[part, at[part]] as [P, LookSpot]] : []))

  return surface === 'desktop' && spots.every(([, s]) => s.x >= 0 && s.y >= 0 && s.x + s.w <= columns) ? spots : []
}

/** The room free parts need: they take none themselves. */
export const roomFor = (spots: readonly (readonly [string, LookSpot])[]): Partial<BoxProps> =>
  spots.length === 0 ? {} : { alignItems: 'flex-start', minHeight: Math.ceil(Math.max(...spots.map(([, s]) => s.y + s.h))) }

// Words that come from Claude or the person, not from the mod: a look never changes those.
const NOT_OURS = /^(say|skill|look|load|copy)-/

export type Skin = {
  surface: RenderSurface
  /** The mod's own words as the look has them: whole, or piece by piece in "Run + Clinical" and "Design: on". */
  word: (text: string) => string
  look: Look
  kit: Kit
  box: (part: LookPart) => Partial<BoxProps>
  /** `quiet`: the text is dim unless the look gives it a color. */
  text: (part: LookPart, quiet?: boolean) => Partial<TextProps>
}

const boxOf = (s: LookStyle): Partial<BoxProps> => ({
  ...(s.background && { backgroundColor: s.background }),
  ...(s.border && { borderStyle: s.border }),
  ...(s.border && s.borderColor && { borderColor: s.borderColor }),
  ...(s.padX !== undefined && { paddingX: s.padX }),
  ...(s.padY !== undefined && { paddingY: s.padY }),
  ...(s.gap !== undefined && { gap: s.gap }),
})
const textOf = (s: LookStyle): Partial<TextProps> => ({
  ...(s.color && { color: s.color }),
  ...(s.size && { size: s.size }),
  ...(s.weight && { weight: s.weight }),
  ...(s.mono && { mono: true }),
})

/** The elements dressed in a look. The terminal keeps its own colors; buttons are redrawn on the desktop app alone, the others show a label only. */
export function dress(kit: Kit, look: Look, surface: RenderSurface): Skin {
  const style = (part: LookPart): LookStyle => (surface === 'terminal' ? {} : (look.parts?.[part] ?? {}))
  const { Box, Text, Button: Plain } = kit
  const words = look.words ?? {}
  const swap = (text: string) => (Object.hasOwn(words, text) && words[text]?.trim()) || text
  const word = (text: string) => (swap(text) !== text ? swap(text) : text.split(/( \+ |: )/).map(swap).join(''))
  const Button = (given: ButtonProps & { children?: unknown }) => {
    const props = given.label === undefined || NOT_OURS.test(given.key ?? '') ? given : { ...given, key: given.key ?? given.label, label: word(given.label) }
    const { children, label, variant, ...rest } = props
    if (surface === 'desktop' && props.plain && [children ?? label].flat().every(c => typeof c !== 'object') && Object.keys(style('link')).length > 0) {
      return (
        <Plain {...rest} label={label} plain>
          <Text {...textOf(style('link'))}>{(children ?? label) as never}</Text>
        </Plain>
      )
    }
    const own = props.key === 'mode' ? { ...style('button'), ...style('mode') } : style(variant === 'primary' ? 'main' : 'button')
    if (surface !== 'desktop' || props.plain || Object.keys(own).length === 0) {
      return Plain(props as never)
    }

    return (
      <Plain {...rest} label={label} plain>
        <Box paddingX="sm" paddingY="xs" {...boxOf(own)}>
          <Text {...textOf(own)}>{(children ?? label) as never}</Text>
        </Box>
      </Plain>
    )
  }

  return {
    surface,
    word,
    look,
    kit: { ...kit, Button: Button as Kit['Button'] },
    box: part => boxOf(style(part)),
    text: (part, quiet = false) => ({ ...(quiet && !style(part).color && { dimColor: true }), ...textOf(style(part)) }),
  }
}

export async function skinOf($: EngineInterface, kit: Kit, surface: RenderSurface): Promise<Skin> {
  return dress(kit, LOOKS[await lookName($)] ?? {}, surface)
}
