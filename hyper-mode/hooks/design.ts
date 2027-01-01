import type { EngineInterface } from 'claude-code'

import type { Chat, DesignSkill } from '../types'
import { DESIGN_TYPES } from './text'

export type Library = { folder: string; skills: DesignSkill[] }

let kept: Library | null = null

const isSkill = (item: unknown): item is DesignSkill => {
  const { name, type, about } = (item ?? {}) as Partial<DesignSkill>

  return typeof name === 'string' && typeof about === 'string' && DESIGN_TYPES.some(t => t === type)
}

/** The skills in this mod's own `design-library` folder; none where that is missing. */
export async function getLibrary($: EngineInterface, isFresh = false): Promise<Library> {
  if (kept !== null && !isFresh) {
    return kept
  }
  try {
    const library = `${$.plugin.root.replace(/\\/g, '/')}/design-library`
    const listed: unknown = JSON.parse(await $.fs.read(`${library}/index.json`))
    kept = { folder: `${library}/skills`, skills: Array.isArray(listed) ? listed.filter(isSkill) : [] }

    return kept
  } catch {
    return { folder: '', skills: [] }
  }
}

/** The ones Claude may pick from in this chat. */
export const chosen = ({ isDesign, designTypes, designOff }: Chat, { skills }: Library): DesignSkill[] =>
  isDesign ? skills.filter(s => designTypes.includes(s.type) && !designOff.includes(s.name)) : []
