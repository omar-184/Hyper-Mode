import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Chat, Note, Project, View } from '../types'

export const NAME = 'hyper-mode'

const NEW_CHAT: Chat = {
  mode: 'off', isAdhd: false, isClinical: false, isDesign: false, designTypes: [], designOff: [], card: null, told: [], isLost: false,
}
const NEW_VIEW: View = {
  ask: 'none', isHidden: false, isBusy: false, countdown: null, armed: null, isOfferClosed: false,
}
const NEW_PROJECT: Project = { ticks: [], notes: [] }

const chat = atom({ plugin: 'hyper-mode', key: 'chat' } as const, NEW_CHAT, { shape: 'chat-2' })
const view = atom({ plugin: 'hyper-mode', key: 'view' } as const, NEW_VIEW, { shape: 'view-1' })
const project = atom({ plugin: 'hyper-mode', key: 'project' } as const, NEW_PROJECT, { shape: 'project-2' })

export async function getChat($: EngineInterface): Promise<Chat> {
  // A chat from before 0.5.0 has no Clinical or Design of its own.
  return { ...NEW_CHAT, ...(await read($, chat)) }
}

export async function setChat($: EngineInterface, change: Partial<Chat>) {
  await update($, chat, old => ({ ...old, ...change }), { lasts: 'transcript' })
}

export async function getView($: EngineInterface): Promise<View> {
  return read($, view)
}

export async function setView($: EngineInterface, change: Partial<View>) {
  await update($, view, old => ({ ...old, ...change }))
}

export async function getProject($: EngineInterface): Promise<Project> {
  return read($, project)
}

/** One name per project folder, the same from any drive-letter case and from its worktrees. */
async function projectKey($: EngineInterface): Promise<string> {
  const root = (await $.session.root()).replace(/\\/g, '/').toLowerCase()

  return `project:${root.replace(/\/\.claude\/worktrees\/.*$/, '').replace(/\/+$/, '')}`
}

/** The desktop app starts a new chat in a spare folder and moves it to its project with the first message. */
export async function isInSpare($: EngineInterface): Promise<boolean> {
  return /\/spares\/spare-[^/]+$/.test(await projectKey($))
}

/** Holds only what was set in that folder. */
async function getStored($: EngineInterface, key: string) {
  return (await $.store.get(key)) as Partial<Project> | undefined
}

/** Reads what is stored for this folder afresh: another chat may have written it since. */
export async function loadProject($: EngineInterface): Promise<Project> {
  if (await isInSpare($)) {
    return getProject($)
  }
  const value: Project = { ...NEW_PROJECT, ...(await getStored($, await projectKey($))) }
  await update($, project, () => value)

  return value
}

export async function changeProject($: EngineInterface, change: (old: Project) => Partial<Project>) {
  const old = await loadProject($)
  const made = change(old)
  if (!(await isInSpare($))) {
    const key = await projectKey($)
    await $.store.set(key, { ...(await getStored($, key)), ...made })
  }
  await update($, project, () => ({ ...old, ...made }))
}

const MAX_NOTES = 5
const OFFER_FOR_MS = 14 * 24 * 60 * 60_000

/** Those nobody loaded yet first, then the newest; a note with the same title replaces the older one. */
export const withNote = (list: readonly Note[], note: Note): Note[] =>
  [note, ...list.filter(n => n.title !== note.title)].sort((a, b) => Number(a.isUsed) - Number(b.isUsed)).slice(0, MAX_NOTES)

/** The note a new chat in this folder should offer. */
export const noteToOffer = (list: readonly Note[], now: number): Note | null =>
  list.find(n => !n.isUsed && now - n.at < OFFER_FOR_MS) ?? null
