import { atom, read, update } from 'claude-code'
import type { EngineInterface, Timer } from 'claude-code'

import type { PagesState, RepoState } from '../types'
import { ago } from './usage'

const repos = atom({ plugin: 'hyper-mode', key: 'repos' } as const, [] as RepoState[], { shape: 'repos-2' })

/** A git command that can change what the panel says about a repository. */
const CHANGES_GIT = /\bgit\b[^\n|;&]*\b(?:push|commit|merge|pull|checkout|switch|reset|rebase|revert|stash|tag)\b/
/** One that can start a GitHub Pages build, or switch Pages on. */
const STARTS_BUILD =
  /\bgit\b[^\n|;&]*\bpush\b|\bgh\b[^\n|;&]*\bpr\s+merge\b|\bgh\s+api\b(?=[^\n|;&]*\/pages\b)[^\n|;&]*\b(?:POST|PUT)\b/

const POLL_MS = 20_000
const WATCH_FOR_MS = 15 * 60_000

// owner/repo per repo path once looked up; null when GitHub says it has no Pages site.
const pagesSlug = new Map<string, string | null>()
let watcher: Timer | undefined
let isRefreshing = false

function slugOf(remote: string): string | null {
  const match = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(\.git)?\/?$/.exec(remote.trim())

  return match ? `${match[1]}/${match[2]}` : null
}

async function git($: EngineInterface, cwd: string, args: string[]): Promise<string | null> {
  try {
    const ran = await $.process.run(['git', '-C', cwd, ...args], { timeoutMs: 15_000 })

    return ran.exitCode === 0 ? ran.stdout.trim() : null
  } catch {
    return null
  }
}

async function findRepos($: EngineInterface): Promise<string[]> {
  const root = await $.session.cwd()
  const candidates = [root]
  try {
    for (const entry of await $.fs.list(root)) {
      if (entry.kind === 'dir' && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
        const child = `${root}/${entry.name}`
        if (await $.fs.exists(`${child}/.git`)) {
          candidates.push(child)
        }
      }
    }
  } catch {
    // An unreadable folder just means fewer candidates.
  }
  const tops = new Set<string>()
  for (const dir of candidates) {
    const top = await git($, dir, ['rev-parse', '--show-toplevel'])
    if (top) {
      tops.add(top)
    }
  }

  return [...tops]
}

/** Asks GitHub, as a merge made there may not be in this folder yet. A squash merge, or work not pushed, stays unknown. */
async function hasHead($: EngineInterface, slug: string, built: string, head: string): Promise<PagesState['hasHead']> {
  if (built === head) {
    return 'yes'
  }
  const ran = await $.process.run(['gh', 'api', `repos/${slug}/compare/${built}...${head}`, '--jq', '.status'], { timeoutMs: 20_000 })

  return ran.exitCode !== 0 ? 'unknown' : ({ identical: 'yes', behind: 'yes', ahead: 'no' } as const)[ran.stdout.trim()] ?? 'unknown'
}

async function readPages($: EngineInterface, path: string, head: string): Promise<PagesState | null> {
  const slug = pagesSlug.has(path) ? pagesSlug.get(path) : slugOf((await git($, path, ['remote', 'get-url', 'origin'])) ?? '')
  if (!slug) {
    return null
  }
  pagesSlug.set(path, slug)
  try {
    const ran = await $.process.run(['gh', 'api', `repos/${slug}/pages/builds/latest`], { timeoutMs: 20_000 })
    if (ran.exitCode !== 0) {
      // Only "not found" means there is no site; a network or sign-in fault is asked again next time.
      if (/\b404\b/.test(`${ran.stderr}${ran.stdout}`)) {
        pagesSlug.set(path, null)
      }

      return null
    }
    const build = JSON.parse(ran.stdout) as { status?: string; commit?: string; updated_at?: string }

    return {
      status: build.status ?? 'unknown',
      at: Date.parse(build.updated_at ?? '') || 0,
      hasHead: await hasHead($, slug, build.commit ?? '', head),
    }
  } catch {
    return null
  }
}

async function readRepo($: EngineInterface, path: string): Promise<RepoState | null> {
  const head = await git($, path, ['rev-parse', 'HEAD'])
  if (head === null) {
    return null
  }
  const branch = (await git($, path, ['rev-parse', '--abbrev-ref', 'HEAD'])) ?? '?'
  const status = (await git($, path, ['status', '--porcelain'])) ?? ''
  const ahead = await git($, path, ['rev-list', '--count', '@{u}..HEAD'])

  return {
    name: path.split(/[\\/]/).pop() ?? path,
    path,
    branch,
    changed: status === '' ? 0 : status.split('\n').length,
    ahead: ahead === null ? null : Number(ahead),
    head,
    pages: await readPages($, path, head),
  }
}

export async function getRepos($: EngineInterface): Promise<RepoState[]> {
  return read($, repos)
}

/** A fresh reading, or null while an earlier one is still under way. */
async function refreshRepos($: EngineInterface): Promise<RepoState[] | null> {
  if (isRefreshing) {
    return null
  }
  isRefreshing = true
  try {
    const found: RepoState[] = []
    for (const path of await findRepos($)) {
      const repo = await readRepo($, path)
      if (repo) {
        found.push(repo)
      }
    }
    await update($, repos, () => found)

    return found
  } finally {
    isRefreshing = false
  }
}

/** Reads the repositories in the background. A fault only leaves the last reading up. */
export function refreshSoon($: EngineInterface) {
  refreshRepos($).catch(() => undefined)
}

const isBuilding = (pages: PagesState) => pages.status === 'building' || pages.status === 'queued'

/** After a push: ask until every Pages site serves the pushed commit, and say so once. */
async function watchDeploy($: EngineInterface) {
  watcher?.cancel()
  const until = (await $.clock.now()) + WATCH_FOR_MS
  const announced = new Set<string>()
  watcher = $.clock.every(POLL_MS, () => {
    void (async () => {
      pagesSlug.clear() // The site may be new: "none" from before the push does not count.
      const list = await refreshRepos($)
      if (list === null) {
        return // One begun before the push would call the old build live.
      }
      for (const { path, name, head, pages } of list) {
        const key = `${path}:${head}:${pages?.status}`
        if (pages?.hasHead !== 'yes' || announced.has(key)) {
          continue
        }
        if (pages.status === 'built') {
          announced.add(key)
          $.ui.toast(`${name} is live on GitHub Pages`, { timeoutMs: 8000 })
        }
        if (pages.status === 'errored') {
          announced.add(key)
          $.ui.toast(`${name}: the GitHub Pages build failed`, { timeoutMs: 12_000 })
        }
      }
      // A look that failed is not the end: only "no site" and a finished build are.
      const isDone = ({ path, pages }: RepoState) =>
        pages === null ? !pagesSlug.get(path) : pages.hasHead === 'yes' && !isBuilding(pages)
      if (list.every(isDone) || (await $.clock.now()) > until) {
        watcher?.cancel()
        watcher = undefined
      }
    })()
  })
}

/** After a shell command that worked: bring the panel up to date, and follow the site after a push. */
export async function afterCommand($: EngineInterface, command: string) {
  if (STARTS_BUILD.test(command)) {
    await watchDeploy($)
  }
  if (STARTS_BUILD.test(command) || CHANGES_GIT.test(command)) {
    refreshSoon($)
  }
}

export type Words = { text: string; tone: 'good' | 'busy' | 'bad'; isNews?: true }

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Whether the work in a repository is saved and sent, in plain words. */
export function repoWords(repo: RepoState): Words {
  const open = [
    ...(repo.changed > 0 ? [`${count(repo.changed, 'file')} not committed`] : []),
    ...(repo.ahead === null ? ['branch not pushed yet'] : repo.ahead > 0 ? [`${count(repo.ahead, 'commit')} not pushed`] : []),
  ]

  return open.length === 0 ? { text: 'Everything committed and pushed', tone: 'good' } : { text: open.join(', '), tone: 'busy' }
}

/** Whether the live site shows the latest commit; null when there is no site. */
export function siteWords(pages: PagesState | null, now: number): Words | null {
  if (pages === null) {
    return null
  }
  if (isBuilding(pages)) {
    return { text: 'Site building…', tone: 'busy', isNews: true }
  }
  if (pages.status === 'errored') {
    return { text: 'Site build failed', tone: 'bad', isNews: true }
  }

  const when = ago(now - pages.at)

  return {
    yes: { text: `Site live ✓ ${when}`, tone: 'good' },
    no: { text: `Site shows an older version (${when})`, tone: 'busy' },
    unknown: { text: `Site built ${when}, maybe without this work`, tone: 'busy' },
  }[pages.hasHead] as Words
}
