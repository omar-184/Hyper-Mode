import type { EngineInterface, RenderChildren, RenderElement, RenderSurface, SessionRateLimit, TextProps } from 'claude-code'

import type { DesignType, Note, PanelPart, RepoState } from '../types'
import { pressFinish, pressHandoff, pressLoad, setDesignSkills, toggleDesignType, toggleTick } from './actions'
import { getLibrary } from './design'
import { getRepos, repoWords, siteWords } from './publish'
import type { Words } from './publish'
import type { Kit } from './row'
import { modeButtons, moveButtons, moveText, switchButton } from './row'
import { arrange, lookName, PANEL_PARTS, roomFor, spotsOf, wearLook } from './skin'
import type { Skin } from './skin'
import { LOOKS } from './looks'
import { getChat, getProject, getView, setView } from './state'
import { ADHD_HINT, CLINICAL_HINT, DESIGN_HINT, DESIGN_NAMES, DESIGN_TYPES, inList, MODE_HINTS, modeName, STEP_NAMES, STEPS } from './text'
import { ago, inWords, longName, resetTime } from './usage'

const MAX_LEFT = 5
const MAX_SKILLS = 12
const TONES: Record<Words['tone'], string> = { good: 'success', busy: 'warning', bad: 'error' }

export async function drawPanel($: EngineInterface, skin: Skin, surface: RenderSurface, isSmall: boolean, columns: number): Promise<RenderElement> {
  const { kit, look, word } = skin
  const { Box, Button } = kit
  const Text = ((props: TextProps & { children?: unknown }) => kit.Text({ ...skin.text('body'), ...props } as never)) as Kit['Text']
  const now = await $.clock.now()
  const { mode, isAdhd, isClinical, isDesign, designTypes, designOff, card } = await getChat($)
  const view = await getView($)
  const { isBusy } = view
  const { ticks, notes } = await getProject($)

  if (isSmall) {
    return (
      <Box flexDirection="column">
        <Text weight="semibold">{word(modeName(mode, isClinical, isDesign) || 'No mode')}</Text>
        <Text wrap="wrap" maxLines={3}>
          {isBusy ? 'Claude is working.' : card === null ? 'No next step yet.' : moveText(card)}
        </Text>
      </Box>
    )
  }

  const section = (title: string, body: RenderChildren) => (
    <Box flexDirection="column" gap="xs" {...skin.box('section')}>
      <Text weight="semibold" {...skin.text('title')}>
        {title}
      </Text>
      {body}
    </Box>
  )
  const between = (left: RenderChildren, right: RenderChildren) => (
    <Box justifyContent="space-between" alignItems="center" gap={1}>
      <Box flexDirection="column" flexShrink={1} minWidth={0}>
        {left}
      </Box>
      <Box flexShrink={0} gap={1}>
        {right}
      </Box>
    </Box>
  )
  const hint = (text: string) => (
    <Text size="footnote" {...skin.text('hint', true)} wrap="wrap">
      {word(text)}
    </Text>
  )

  const bar = (limit: SessionRateLimit) => {
    const used = Math.min(100, Math.max(0, Math.round(limit.percentUsed)))
    const reset = resetTime(limit)
    const isTerminal = surface === 'terminal'
    const height = isTerminal ? 1 : 0.3

    return (
      <Box flexDirection="column">
        {between(
          <Text>{longName(limit.kind)}</Text>,
          <Text dimColor tabular>
            {used}%{reset === null ? '' : `, resets in ${inWords(reset - now)}`}
          </Text>,
        )}
        <Box width="100%" height={height} backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'}>
          <Box width={`${used}%`} height={height} backgroundColor={used >= 90 ? 'error' : used >= 75 ? 'warning' : 'suggestion'} />
        </Box>
      </Box>
    )
  }

  const repoRow = (repo: RepoState) => {
    const saved = repoWords(repo)
    const site = siteWords(repo.pages, now)

    return (
      <Box flexDirection="column">
        <Text>
          {repo.name} <Text dimColor>{repo.branch}</Text>
        </Text>
        <Text color={TONES[saved.tone]}>{saved.text}</Text>
        {site !== null && <Text color={TONES[site.tone]}>{site.text}</Text>}
      </Box>
    )
  }

  const noteRow = (note: Note) =>
    between(
      <Text dimColor={note.isUsed} wrap="truncate-end" maxLines={1}>
        {note.title} ({ago(now - note.at)})
      </Text>,
      [
        <Button key={`load-${note.at}`} label="Load" onPress={() => pressLoad($, note)} />,
        <Button
          key={`copy-${note.at}`}
          label="Copy"
          plain
          dimColor
          onPress={async press => {
            const { isCopied } = await $.ui.copy({ text: note.text, surface: press.surface })
            $.ui.toast(isCopied ? 'Handoff note copied.' : 'Could not copy the note here.')
          }}
        />,
      ],
    )

  const { skills } = await getLibrary($)
  const fold = view.design ?? { isOpen: false, type: null, isAll: false }
  const tick = (key: string, name: string, isOn: boolean, onPress: () => unknown) => (
    <Button key={key} label={`${name}, ${isOn ? 'ticked' : 'not ticked'}`} {...(key.startsWith('skill-') ? { plain: true as const } : {})} onPress={onPress}>
      {isOn ? '☑' : '☐'} {name}
    </Button>
  )

  const designSkills = (type: DesignType) => {
    const all = skills.filter(s => s.type === type)
    const names = all.map(s => s.name)
    const isNone = names.every(n => designOff.includes(n))
    const shown = fold.isAll ? names : names.slice(0, MAX_SKILLS)

    return (
      <Box flexDirection="column" gap="xs" paddingLeft={2}>
        <Box flexWrap="wrap" gap={1}>
          {shown.map(name => tick(`skill-${name}`, name, !designOff.includes(name), () => setDesignSkills($, [name], designOff.includes(name))))}
        </Box>
        <Box flexWrap="wrap" gap={1}>
          {names.length > MAX_SKILLS && (
            <Button
              key="skills-more"
              label={fold.isAll ? 'Show fewer' : `Show all ${names.length}`}
              onPress={() => setView($, { design: { ...fold, isAll: !fold.isAll } })}
            />
          )}
          <Button key="skills-all" label={isNone ? 'Tick all' : 'Untick all'} onPress={() => setDesignSkills($, names, isNone)} />
        </Box>
      </Box>
    )
  }

  const designRow = (type: DesignType) => {
    const names = skills.filter(s => s.type === type).map(s => s.name)
    const isOpen = fold.type === type
    const count = names.filter(n => !designOff.includes(n)).length

    return (
      <Box flexDirection="column" gap="xs">
        {between(
          tick(`design-${type}`, DESIGN_NAMES[type], designTypes.includes(type), () => toggleDesignType($, type)),
          <Button
            key={`skills-${type}`}
            label={`${isOpen ? 'Hide' : 'Choose'} the ${DESIGN_NAMES[type]} skills`}
            plain
            onPress={() => setView($, { design: { isOpen: true, type: isOpen ? null : type, isAll: false } })}
          >
            {count} of {names.length} {isOpen ? '▾' : '▸'}
          </Button>,
        )}
        {isOpen && designSkills(type)}
      </Box>
    )
  }

  const ticked = DESIGN_TYPES.filter(type => designTypes.includes(type)).map(type => DESIGN_NAMES[type])
  const { rateLimits } = await $.session.usage()
  const repos = await getRepos($)

  const drawn: Record<PanelPart, RenderChildren> = {
    mode:
      section(word('Mode'), [
        <Box flexWrap="wrap" gap={1}>
          {modeButtons($, kit, mode)}
        </Box>,
        hint(MODE_HINTS[mode]),
        between(hint(CLINICAL_HINT), switchButton($, kit, 'Clinical', isClinical)),
        between(hint(ADHD_HINT), switchButton($, kit, 'ADHD', isAdhd)),
      ]),
    design:
      section(word('Design'), [
        between(
          hint(skills.length === 0 ? 'This copy of Hyper Mode has no design library, so this does nothing here.' : DESIGN_HINT),
          switchButton($, kit, 'Design', isDesign),
        ),
        skills.length > 0 && (
          <Button
            key="design-settings"
            label={`${fold.isOpen ? 'Close' : 'Open'} the design settings`}
            plain
            onPress={() => setView($, { design: { ...fold, isOpen: !fold.isOpen } })}
          >
            {fold.isOpen ? '▾' : '▸'} Settings: {ticked.join(', ') || 'no type ticked'}
          </Button>
        ),
        ...(skills.length > 0 && fold.isOpen ? DESIGN_TYPES.map(designRow) : []),
      ]),
    next:
      (card !== null || isBusy) &&
        section(word('Next'), [
          isBusy ? (
            <Text dimColor>Claude is working.</Text>
          ) : (
            card !== null && (
              <Box flexDirection="column" gap="xs">
                <Text wrap="wrap">{moveText(card)}</Text>
                <Box gap={1} flexWrap="wrap" justifyContent="flex-end">
                  {moveButtons($, kit, card, view, mode)}
                </Box>
              </Box>
            )
          ),
        ]),
    you:
      card !== null &&
        card.by !== 'you' &&
        card.you.length > 0 &&
        section(word('For you'), card.you.map(item => <Text wrap="wrap">• {item}</Text>)),
    left:
      card !== null &&
        card.left.length > 0 &&
        section(`${word('Left')} (${card.left.length})`, [
          ...card.left.slice(0, MAX_LEFT).map(item => <Text wrap="wrap">• {item}</Text>),
          card.left.length > MAX_LEFT && <Text dimColor>and {card.left.length - MAX_LEFT} more</Text>,
        ]),
    usage:
      rateLimits.length > 0 && section(word('Usage'), rateLimits.map(bar)),
    publish:
      repos.length > 0 && section(word('Publish'), repos.map(repoRow)),
    finish:
      repos.length > 0 &&
        section(word('Finish'), [
          <Box flexWrap="wrap" gap={1}>
            {STEPS.map(step => (
              <Button
                key={`tick-${step}`}
                label={`${STEP_NAMES[step]}, ${ticks.includes(step) ? 'ticked' : 'not ticked'}`}
                onPress={() => toggleTick($, step)}
              >
                {ticks.includes(step) ? '☑' : '☐'} {word(STEP_NAMES[step])}
              </Button>
            ))}
          </Box>,
          between(
            hint(
              ticks.length === 0
                ? 'Tick what Claude may do. It then does all of it and reports once.'
                : `You approve: ${inList(ticks.map(s => STEP_NAMES[s].toLowerCase()))}. Claude does it all and reports once.`,
            ),
            ticks.length > 0 && <Button key="finish" label="Finish" variant="primary" onPress={() => pressFinish($, ticks)} />,
          ),
        ]),
    handoff:
      section(word('Handoff'), [
        between(hint('Save where you are for the next chat in this folder.'), <Button key="handoff" label="Save" onPress={() => pressHandoff($)} />),
        ...notes.map(noteRow),
      ]),
  }
  const names = Object.keys(LOOKS)
  const worn = await lookName($)
  const shown = arrange(PANEL_PARTS, look.panel, look.panelHidden)
  const spots = spotsOf(look.panelAt, shown, surface, columns)

  return (
    <Box flexDirection="column" gap="md" padding={surface === 'terminal' ? 0 : 'sm'} {...skin.box('panel')} minHeight={roomFor(spots).minHeight}>
      {shown.filter(part => !spots.some(([free]) => free === part)).map(part => drawn[part])}
      {names.length > 1 &&
        section('Look', (
          <Box flexWrap="wrap" gap={1}>
            {names.map(name => (
              <Button key={`look-${name}`} label={name} variant={name === worn ? 'primary' : 'secondary'} onPress={() => wearLook($, name)} />
            ))}
          </Box>
        ))}
      {spots.map(([part, { x, y, w }]) => (
        <Box position="absolute" left={x} top={y} width={w} flexDirection="column">
          {drawn[part]}
        </Box>
      ))}
    </Box>
  )
}
