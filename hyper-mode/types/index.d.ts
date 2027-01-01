/** How Claude works in this chat. Clinical is a separate switch that adds to any of these. */
export type Mode = 'off' | 'plan' | 'run' | 'check'

/** A set of rules Claude can be given. */
export type RuleSet = Exclude<Mode, 'off'> | 'clinical' | 'design' | 'adhd'

/** The kinds of design work the library is sorted into. */
export type DesignType = 'ui' | 'brand' | 'motion' | '3d' | 'slides'

/** One skill of the design library, as its `index.json` lists it. */
export type DesignSkill = { name: string; type: DesignType; about: string }

/** Who moves next: Claude alone, Claude after a yes, the person, or nobody. */
export type Owner = 'claude' | 'approve' | 'you' | 'wait'

export type Card = {
  /** The one next action. */
  next: string
  by: Owner
  /** What only the person can do. */
  you: string[]
  /** What remains, short items. */
  left: string[]
  /** Replies that move the chat on, word for word, the recommended one first. */
  say?: string[]
}

/** Kept with the conversation: a resumed chat has it back, and an edited message puts back what stood then. */
export type Chat = {
  mode: Mode
  /** On in every chat until the person stops it in that one. */
  isAdhd: boolean
  /** Like the mode, these belong to this chat alone: a new one starts with both off. */
  isClinical: boolean
  isDesign: boolean
  designTypes: DesignType[]
  /** Skills switched off by name; the rest of a ticked type counts, also ones added later. */
  designOff: string[]
  card: Card | null
  /** The rules Claude was given in this chat. */
  told: RuleSet[]
  /** A summary has replaced the text those rules were in. */
  isLost: boolean
  /** The design skills Claude was last given to choose from. */
  toldSkills?: string
}

/** What the row and the panel show in this chat right now. */
export type View = {
  /** The question the row asks in place of the next step. */
  ask: 'none' | 'mode' | 'approve' | 'say'
  /** The reply that waits for a second press, while `ask` is `say`. */
  saying?: string
  isHidden: boolean
  /** True while a turn of the main chat runs. */
  isBusy: boolean
  /** Run mode is about to send `next` by itself at `at` (ms since the epoch). */
  countdown: { at: number; next: string } | null
  /** A resume waiting for the usage limit to reset. */
  armed: Armed | null
  /** The person does not want the waiting handoff note in this chat. */
  isOfferClosed: boolean
  /** The design settings in the panel: folded out or not, and which type shows its skills. */
  design?: { isOpen: boolean; type: DesignType | null; isAll: boolean }
}

export type Armed = {
  /** When the resume prompt fires, ms since the epoch; 0 once it has fired. */
  at: number
  /** How many automatic resumes in a row have hit the limit again. */
  attempts: number
}

/** One step the Finish button can approve. */
export type Step = 'commit' | 'merge' | 'push' | 'release' | 'tidy'

export type Note = { title: string; text: string; at: number; isUsed: boolean }

/** Remembered for each project folder, in `$.store`. */
export type Project = {
  ticks: Step[]
  /** Handoff notes, newest first. */
  notes: Note[]
}

export type PagesState = {
  /** GitHub's build status: `built`, `building`, `queued`, `errored`. */
  status: string
  /** When the build last changed, ms since the epoch. */
  at: number
  /** Whether the latest build holds the local HEAD commit. */
  hasHead: 'yes' | 'no' | 'unknown'
}

export type RepoState = {
  name: string
  path: string
  branch: string
  /** Files with uncommitted changes. */
  changed: number
  /** Commits not on the upstream branch; null when there is no upstream. */
  ahead: number | null
  head: string
  /** Null when the repo has no GitHub Pages site (or gh cannot read it). */
  pages: PagesState | null
}

declare module 'claude-code' {
  interface PluginState {
    'hyper-mode': {
      chat: Shaped<Chat>
      view: Shaped<View>
      project: Shaped<Project>
      repos: Shaped<RepoState[]>
    }
  }
}
