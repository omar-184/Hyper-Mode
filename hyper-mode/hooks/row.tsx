import type { ElementTable, EngineInterface, RenderChildren, RenderElement } from 'claude-code'

import type { Card, Mode, RowPart, View } from '../types'
import {
  cancelResume, chooseMode, openPanel, pauseRun, pressApprove, pressDidMine, pressDo, pressLoad, pressReply, pressSureReply, pressYes, resume, setAdhd, setClinical, setDesign,
} from './actions'
import { repliesOf, startsPlan } from './card'
import { getRepos, siteWords } from './publish'
import { getChat, getProject, getView, isInSpare, noteToOffer, setView } from './state'
import { arrange, roomFor, ROW_PARTS, spotsOf } from './skin'
import type { Skin } from './skin'
import { MODE_NAMES, modeName } from './text'
import { ago, clockTime, inWords } from './usage'

/** The elements every surface has. */
export type Kit = Pick<ElementTable<'desktop'>, 'Box' | 'Text' | 'Button'>

const MODES: readonly Mode[] = ['off', 'plan', 'run', 'check']

/** The mode buttons, the one in force drawn as the main one. */
export function modeButtons($: EngineInterface, { Button }: Kit, current: Mode): RenderChildren[] {
  return MODES.map(mode => (
    <Button
      key={`mode-${mode}`}
      label={MODE_NAMES[mode]}
      variant={mode === current ? 'primary' : 'secondary'}
      onPress={() => chooseMode($, mode)}
    />
  ))
}

/** The switches that go with any mode. */
export function switchButton($: EngineInterface, { Button }: Kit, name: 'Clinical' | 'Design' | 'ADHD', isOn: boolean): RenderChildren {
  return (
    <Button
      key={name.toLowerCase()}
      label={`${name}: ${isOn ? 'on' : 'off'}`}
      variant={isOn ? 'primary' : 'secondary'}
      onPress={() => (name === 'ADHD' ? setAdhd($, !isOn) : name === 'Design' ? setDesign($, !isOn) : setClinical($, !isOn))}
    />
  )
}

const asLabel = (reply: string) => reply.charAt(0).toUpperCase() + reply.slice(1)

/** The button for the next step, by whose move it is. An approval takes a second press. */
export function moveButtons($: EngineInterface, { Button }: Kit, shown: Card, { ask, saying }: View, mode: Mode): RenderChildren[] {
  if (ask === 'say' && saying !== undefined && shown.by === 'you') {
    return [
      <Button key="say-yes" label={`Yes, send "${saying}"`} variant="primary" onPress={() => pressSureReply($, saying)} />,
      <Button key="not-now" label="Not now" onPress={() => setView($, { ask: 'none' })} />,
    ]
  }
  if (ask === 'approve' && shown.by === 'approve') {
    return [
      ...(startsPlan(shown, mode)
        ? [
            <Button key="yes" label="Yes, start" variant="primary" onPress={() => pressYes($, shown, 'plan')} />,
            <Button key="yes-run" label="Yes, in Run mode" onPress={() => pressYes($, shown, 'plan in Run mode')} />,
          ]
        : [<Button key="yes" label="Yes, approve" variant="primary" onPress={() => pressYes($, shown, 'step')} />]),
      <Button key="not-now" label="Not now" onPress={() => setView($, { ask: 'none' })} />,
    ]
  }
  if (shown.by === 'claude') {
    return [<Button key="do" label="Do it" variant="primary" onPress={() => pressDo($, shown)} />]
  }
  if (shown.by === 'approve') {
    return [<Button key="approve" label="Approve…" onPress={() => pressApprove($)} />]
  }
  const replies = repliesOf(shown)
  if (replies.length > 0) {
    return replies.map((reply, i) => (
      <Button key={`say-${i}`} label={asLabel(reply)} variant={i === 0 ? 'primary' : 'secondary'} onPress={() => pressReply($, shown, reply)} />
    ))
  }

  return shown.by === 'you' ? [<Button key="did" label="I've done it" onPress={() => pressDidMine($, shown)} />] : []
}

/** What the next step says, by whose move it is. */
export const moveText = (shown: Card): string =>
  shown.by === 'you'
    ? `You: ${shown.you.join('; ') || shown.next || 'pick a reply'}`
    : shown.next || (shown.left.length > 0 ? 'Nothing to do right now.' : 'Nothing left to do.')

/** The one row above the message box, or null for none. */
export async function drawRow($: EngineInterface, skin: Skin, isWorking: boolean, columns: number): Promise<RenderElement | null> {
  const { kit } = skin
  const { Box, Text, Button } = kit
  const now = await $.clock.now()
  const { mode, isAdhd, isClinical, isDesign, card } = await getChat($)
  const view = await getView($)
  const { notes } = await getProject($)
  const turns = await $.session.turns()

  const isNarrow = columns < 60
  // Long replies would squeeze the words beside them, so they go beneath as well.
  const isTight = columns < 60 + (card === null ? 0 : repliesOf(card).join('').length)
  // `isWhole`: the words may not be cut, so where the row is narrow the buttons go beneath them.
  const line = (left: RenderChildren, right: RenderChildren, isWhole = false, free: RenderChildren = null, room = {}) => {
    const isStacked = isWhole && isTight

    return (
      <Box flexDirection={isStacked ? 'column' : 'row'} alignItems={isStacked ? 'stretch' : 'center'} gap={1} {...skin.box('row')} {...room}>
        <Box flexGrow={1} flexShrink={1} minWidth={0} alignItems="center" gap={1}>
          {left}
        </Box>
        <Box flexShrink={0} alignItems="center" justifyContent="flex-end" flexWrap={isStacked ? 'wrap' : 'nowrap'} gap={1}>
          {right}
        </Box>
        {free}
      </Box>
    )
  }
  // Shown whole, never cut: the person is about to agree to it, or to say they did it.
  const allWords = (text: string, color?: string) => (
    <Box flexShrink={1} minWidth={0}>
      <Text {...(color !== undefined && { color })} {...skin.text('step')} wrap="wrap">
        {text}
      </Text>
    </Box>
  )
  // One line. A narrow row would leave only a word or two of it, so there it is shown whole as well.
  const words = (text: string, color?: string) =>
    isNarrow ? (
      allWords(text, color)
    ) : (
      <Box flexShrink={1} minWidth={0}>
        <Text {...(color !== undefined && { color })} {...skin.text('step')} wrap="truncate-end" maxLines={1}>
          {text}
        </Text>
      </Box>
    )

  // Two things run by themselves, so they show even when the row is hidden.
  const { armed, countdown } = view
  if (armed !== null && armed.at > 0) {
    return line(
      allWords(`Usage limit hit. Claude carries on at ${clockTime(armed.at)}, in ${inWords(armed.at - now)}.`, 'warning'),
      [
        <Button key="resume" label="Resume now" onPress={() => resume($, armed.at)} />,
        <Button key="cancel" label="Cancel" plain dimColor onPress={() => cancelResume($)} />,
      ],
      true,
    )
  }
  if (countdown !== null) {
    return line(
      words(`Next in ${Math.max(0, Math.ceil((countdown.at - now) / 1000))}s: ${countdown.next}`),
      <Button key="pause" label="Pause" variant="primary" onPress={() => pauseRun($)} />,
      true,
    )
  }
  if (view.ask === 'approve' && card?.by === 'approve' && !isWorking) {
    return line(
      <Box flexDirection="column" flexShrink={1} minWidth={0}>
        {allWords(startsPlan(card, mode) ? 'Approve the whole plan above?' : `Approve this one step? ${card.next}`)}
        {card.you.length > 0 && allWords(`Still for you: ${card.you.join('; ')}`, 'warning')}
      </Box>,
      moveButtons($, kit, card, view, mode),
      true,
    )
  }
  if (view.ask === 'say' && view.saying !== undefined && card?.by === 'you' && !isWorking) {
    return line(
      allWords(`Send "${view.saying}"? It may approve something final: ${card.next || card.you.join('; ')}`, 'warning'),
      moveButtons($, kit, card, view, mode),
      true,
    )
  }
  if (view.isHidden && view.ask !== 'mode') {
    return null
  }

  const more = (
    <Button key="more" label="Open the Hyper Mode panel" plain dimColor onPress={() => openPanel($)}>
      ⋯
    </Button>
  )
  const hide = (
    <Button key="hide" label="Hide" plain dimColor onPress={() => setView($, { isHidden: true })}>
      ✕
    </Button>
  )
  // Also while the first message is answered: the desktop app gives a new chat its folder only then.
  const offer = turns <= 1 && card === null && !view.isOfferClosed ? noteToOffer(notes, now) : null
  if (offer !== null && view.ask !== 'mode') {
    return line(words(`Pick up: ${offer.title} (${ago(now - offer.at)})`), [
      <Button key="load" label="Load" variant="primary" onPress={() => pressLoad($, offer)} />,
      <Button key="skip" label="Not in this chat" plain dimColor onPress={() => setView($, { isOfferClosed: true })}>
        ✕
      </Button>,
    ])
  }
  if (view.ask === 'mode' || (turns === 0 && card === null && !isWorking)) {
    const isSpare = await isInSpare($)

    return line(
      <Box flexShrink={1} minWidth={0} flexWrap="wrap" alignItems="center" gap={1}>
        {modeButtons($, kit, mode)}
        {switchButton($, kit, 'Clinical', isClinical)}
        {switchButton($, kit, 'Design', isDesign)}
        {switchButton($, kit, 'ADHD', isAdhd)}
      </Box>,
      view.ask === 'mode' ? (
        <Button key="close" label="Close" plain dimColor onPress={() => setView($, { ask: 'none' })} />
      ) : (
        [!isSpare && more, hide]
      ),
    )
  }

  const name = modeName(mode, isClinical, isDesign)
  const chip = (
    <Button key="mode" label={`Work mode: ${name || 'none'}. Change it`} onPress={() => setView($, { ask: 'mode' })}>
      <Text color={mode === 'run' && skin.look.parts?.mode?.color === undefined ? 'autoAccept' : undefined}>{skin.word(name || 'Mode')} ▾</Text>
    </Button>
  )
  // Only what needs a look: a site being built, or one that failed. The rest is in the panel.
  const site = (await getRepos($)).map(repo => siteWords(repo.pages, now)).find(w => w?.isNews)
  const yours = card !== null && card.by !== 'you' ? card.you.length : 0
  const link = (key: string, text: string, color?: string) => (
    <Button key={key} label={text} plain onPress={() => openPanel($)}>
      <Text {...(color !== undefined && { color })} {...skin.text('link', color === undefined)}>
        {text}
      </Text>
    </Button>
  )
  // The step needs the room: beside it only the most pressing link, and none in a narrow row. The panel shows them all.
  const links = [
    yours > 0 && link('yours', `${yours} for you`, 'warning'),
    site && link('site', site.text, site.tone === 'bad' ? 'error' : 'warning'),
    card !== null && card.left.length > 0 && link('left', `${card.left.length} left`),
  ].filter(Boolean)

  const drawn: Record<RowPart, RenderChildren> = {
    mode: chip,
    step:
      !isWorking &&
      card !== null &&
      (card.by === 'you' ? allWords : words)(
        moveText(card), { claude: undefined, wait: 'inactive', approve: 'warning', you: 'warning' }[card.by],
      ),
    moves: !isWorking && card !== null && moveButtons($, kit, card, view, mode),
    links: columns >= 80 && links.slice(0, isWorking ? links.length : 1),
    more,
    hide,
  }
  // The words take the room that is left: what the look puts before them stays on their side.
  const shown = arrange(ROW_PARTS, skin.look.row, skin.look.rowHidden)
  const isWhole = !isWorking && card !== null && card.by !== 'wait'
  const spots = isWhole && isTight ? [] : spotsOf(skin.look.rowAt, shown, skin.surface, columns)
  const order = shown.filter(part => !spots.some(([free]) => free === part))
  const split = order.indexOf('step') + 1

  return line(
    order.slice(0, split).map(part => drawn[part]),
    order.slice(split).map(part => drawn[part]),
    isWhole,
    spots.map(([part, { x, y, w }]) => (
      <Box position="absolute" left={x} top={y} alignItems="center" gap={1} {...(part === 'step' && { width: w })}>
        {drawn[part]}
      </Box>
    )),
    roomFor(spots),
  )
}
