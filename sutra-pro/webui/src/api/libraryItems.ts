/** The Library's templates and skills, one page at a time (GET /api/vault/library, sutra_app/orchestrator/api/vault.py, D530-D549).
 *
 *    ?kind=template|skill[&origin=base,starter,agent][&q=][&offset=0][&limit=24]
 *      -> { kind, items, total, offset, limit, counts: { base, starter, agent, hidden_mock, unverified } }
 *
 *  The SERVER decides what may be shown: an item is listed only when it is built in (`base`, `starter`) or the server could prove an
 *  agent wrote it (`agent`); the mock and the unproven are only counted. This module adds one more guard, because the screen must never
 *  show what is not proven: an item whose `origin` is not one of those three is dropped, and a skill is kept only when its origin is
 *  `agent`. Pure functions plus one read; a read needs no token. */
import { api } from './client'

export type LibraryKind = 'template' | 'skill'
export type LibraryOrigin = 'base' | 'starter' | 'agent'

/** What the Templates tab's "Built-in / Made by agents" choice asks the server for. */
export type OriginFilter = 'all' | 'builtin' | 'agent'

export interface MadeBy {
  run: string
  workflow?: string
  date?: string
}

export interface LibraryCounts {
  base: number
  starter: number
  agent: number
  /** Every template listed, counted once however many versions it has, and once though it has versions of two origins (D805); null from an older server. */
  all: number | null
  /** Made by test runs: counted, never shown. */
  hiddenMock: number
  /** No recorded maker: counted, never shown. */
  unverified: number
}

export interface LibraryTemplate {
  /** The note's vault path. */
  id: string
  name: string
  /** The artifact type's own name ("Website product requirements"). */
  type: string
  /** `v2`. */
  version: string
  kind: 'generic' | 'specialised'
  origin: LibraryOrigin
  madeBy: MadeBy | null
  business: string | null
  /** How many fields the template's record lists (a generic: across its sections); null when the server does not know (never a zero). */
  fields: number | null
  /** The id of the template this one extends (`prd/goals@generic/1`), exactly as its record writes it; null when it names none. */
  extends: string | null
  /** How many runs, other than the one that made it, used the template: counted by the server. */
  reused: number
  /** When the version was written (seconds), null when unknown. */
  mtime: number | null
  /** D805: the template the card stands for (`library/<artifact>/<section>/<slug>`): the server lists one card per template, its newest version shown. */
  family: string | null
  /** How many versions of it the list holds (1 when the server sent none). */
  versionCount: number
  /** How many runs used any of its versions, other than the run that made each: counted once per run by the server. */
  usedRuns: number
  /** The day it was last used (`2026-12-21`), from the using run's id; null when no run used it. */
  lastUsed: string | null
  /** Its versions, newest first. */
  versions: LibraryTemplateVersion[]
}

/** One version under a template's card. */
export interface LibraryTemplateVersion {
  version: number
  origin: LibraryOrigin
  madeBy: MadeBy | null
}

export type RuleWord = 'always' | 'ask' | 'never'

export interface LibrarySkillRule {
  /** The function the rule guides ("audit"). */
  fn: string
  tag: RuleWord
  text: string
}

/** Where a workflow skill stands: on trial (`provisional`) until a with/without test proves it (`proven`), or `dropped`: no builder is given it any more. */
export type SkillStatus = 'provisional' | 'proven' | 'dropped'

/** What a workflow skill (D679) carries besides its name: when to use it, where it stands and its record. */
export interface SkillTrial {
  status: SkillStatus
  /** What the skill gives and when to use it, as the skill itself says. */
  description: string
  /** How many builds were given the skill in its present trial, and how many of them passed their checks: counted by the server. */
  used: number
  passed: number
  /** Used enough, and passed once: worth a promotion test. */
  ready: boolean
  /** How its newest version came to be: written for a need, taken from a listed source, or corrected from a builder's notes. */
  from: 'written' | 'internet' | 'rewrite' | null
  /** The name of the listed source a taken skill came from; null for any other. */
  fromSource: string | null
  /** The need a written skill was written for, in the planner's own words; null for any other. */
  need: string | null
  /** Why a dropped skill was dropped, in the server's words; null for one that is not dropped. */
  why: string | null
  /** Why a skill on trial is not ready for its test yet, in the server's words; null when it is ready or not on trial. */
  waiting: string | null
  /** How many builds used the version shown, and how many of those passed (the totals above count the whole trial). */
  versionUsed: number
  versionPassed: number
  /** The version a build kept for the test was given (it can be older than the version tested); null when not ready. */
  replayVersion: number | null
  /** The name of the workflow whose kept build the test runs again; null when not ready or not sent. */
  replayWorkflow: string | null
  /** The shell the test command is written for ("PowerShell" on Windows); null when the server sent none. */
  testShell: string | null
  /** The command that starts a ready skill's test on this computer (the server names the data folder); null when it is not ready or the server sent none. */
  testCommand: string | null
}

export interface LibrarySkill {
  id: string
  name: string
  functions: string[]
  /** All the rules the skill holds; `rules` carries only the first ones the server sent. */
  ruleCount: number
  rules: LibrarySkillRule[]
  /** `v2`, when the skill is versioned; null when the server sent none (a version is never invented). */
  version: string | null
  madeBy: MadeBy | null
  /** How many runs, other than the one that made it, used the skill: counted by the server. */
  reused: number
  mtime: number | null
  /** A workflow skill's standing and record; null for a skill of rules. */
  trial: SkillTrial | null
}

export interface LibraryPage<T> {
  /** The filter this page was counted for (`filterKeyOf`): its `total` is the pager's only while the screen still asks for that filter. */
  filter: string
  items: T[]
  total: number
  offset: number
  limit: number
  counts: LibraryCounts
}

export interface LibraryRequest {
  kind: LibraryKind
  /** Templates only; empty = every listed origin. */
  origins?: readonly LibraryOrigin[]
  q?: string
  offset: number
  limit: number
}

const NO_COUNTS: LibraryCounts = { base: 0, starter: 0, agent: 0, all: null, hiddenMock: 0, unverified: 0 }

/** The origins a filter asks for; `all` asks for none (the server's default is every listed origin). */
export function originsOf(filter: OriginFilter): LibraryOrigin[] {
  return filter === 'builtin' ? ['base', 'starter'] : filter === 'agent' ? ['agent'] : []
}

/** The filter a list is asked for, as one string: the origins and the search text (never the page, which is not part of what is listed). */
export function filterKeyOf(origins: readonly LibraryOrigin[], q: string): string {
  return `${origins.join(',')}|${q.trim()}`
}

/** The one canonical URL: `kind`, `origin`, `q`, `offset`, `limit` in that order; `origin` and `q` are left out when empty. */
export function libraryUrl(req: LibraryRequest): string {
  const parts = [`kind=${req.kind}`]
  if (req.kind === 'template' && req.origins && req.origins.length > 0) parts.push(`origin=${encodeURIComponent(req.origins.join(','))}`)
  const q = (req.q ?? '').trim()
  if (q) parts.push(`q=${encodeURIComponent(q)}`)
  parts.push(`offset=${req.offset}`, `limit=${req.limit}`)
  return `/api/vault/library?${parts.join('&')}`
}

/* ---------------- wire shapes (library.py `_item`, `library_page`) ---------------- */

interface WireMadeBy {
  run?: unknown
  workflow?: unknown
  date?: unknown
}
interface WireRule {
  function?: unknown
  tag?: unknown
  text?: unknown
}
interface WireItem {
  path?: unknown
  title?: unknown
  name?: unknown
  origin?: unknown
  made_by?: WireMadeBy | null
  artifact?: unknown
  type_label?: unknown
  version?: unknown
  template_kind?: unknown
  business?: unknown
  fields?: unknown
  extends?: unknown
  reused?: unknown
  mtime?: unknown
  rules?: unknown
  rule_count?: unknown
  functions?: unknown
  description?: unknown
  status?: unknown
  used?: unknown
  passed?: unknown
  ready?: unknown
  from?: unknown
  from_source?: unknown
  need?: unknown
  why?: unknown
  test_command?: unknown
  waiting?: unknown
  version_used?: unknown
  version_passed?: unknown
  replay_version?: unknown
  replay_workflow?: unknown
  test_shell?: unknown
  family?: unknown
  version_count?: unknown
  used_runs?: unknown
  last_used?: unknown
  versions?: unknown
}
interface WireVersion {
  version?: unknown
  origin?: unknown
  made_by?: WireMadeBy | null
}
interface WirePage {
  items?: unknown
  total?: unknown
  offset?: unknown
  limit?: unknown
  counts?: Record<string, unknown> | null
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const whole = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : fallback)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const stamp = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** "New today": an item an agent wrote in the last 24 hours. Only an agent-made item can be new: a built-in's time is when the app was installed, not
 *  when anyone made it. `now` is in milliseconds, `mtime` in seconds (the server's own). */
export const NEW_WINDOW_S = 24 * 60 * 60
export function isNewToday(item: { madeBy: MadeBy | null; mtime: number | null }, now: number): boolean {
  if (item.madeBy === null || item.mtime === null) return false
  const age = now / 1000 - item.mtime
  return age >= 0 && age < NEW_WINDOW_S
}

const isListed = (v: unknown): v is LibraryOrigin => v === 'base' || v === 'starter' || v === 'agent'
const isRuleWord = (v: unknown): v is RuleWord => v === 'always' || v === 'ask' || v === 'never'

function madeByOf(raw: WireMadeBy | null | undefined): MadeBy | null {
  const run = text(raw?.run)
  if (!run) return null
  const workflow = text(raw?.workflow)
  const date = text(raw?.date)
  return { run, ...(workflow ? { workflow } : {}), ...(date ? { date } : {}) }
}

/** "agent_prd" -> "agent prd": the type's own name when the server did not send one. */
const typeName = (raw: WireItem): string => text(raw.type_label) || text(raw.artifact).replace(/_/g, ' ') || 'Template'

export function mapTemplate(raw: WireItem): LibraryTemplate | null {
  const id = text(raw.path)
  if (!id || !isListed(raw.origin)) return null
  return {
    id,
    name: text(raw.title) || text(raw.name) || id,
    type: typeName(raw),
    version: `v${whole(raw.version, 1)}`,
    kind: raw.template_kind === 'generic' ? 'generic' : 'specialised',
    origin: raw.origin,
    // only an agent-made template names its maker: the server also sends a seed run's `made_by` for a built-in example, and that run never happened here
    madeBy: raw.origin === 'agent' ? madeByOf(raw.made_by) : null,
    business: text(raw.business) || null,
    fields: typeof raw.fields === 'number' && Number.isFinite(raw.fields) && raw.fields >= 0 ? Math.trunc(raw.fields) : null,
    extends: text(raw.extends) || null,
    reused: whole(raw.reused, 0),
    mtime: stamp(raw.mtime),
    family: text(raw.family) || null,
    versionCount: Math.max(1, whole(raw.version_count, 1)),
    usedRuns: whole(raw.used_runs, whole(raw.reused, 0)),
    lastUsed: /^\d{4}-\d{2}-\d{2}$/.test(text(raw.last_used)) ? text(raw.last_used) : null,
    versions: list(raw.versions).flatMap((v): LibraryTemplateVersion[] => {
      const w = (v ?? {}) as WireVersion
      const n = whole(w.version, 0)
      return n >= 1 && isListed(w.origin) ? [{ version: n, origin: w.origin, madeBy: w.origin === 'agent' ? madeByOf(w.made_by) : null }] : []
    }),
  }
}

/** A skill is shown only when an agent made it: any other origin is dropped here, whatever the server sent. */
export function mapSkill(raw: WireItem): LibrarySkill | null {
  const id = text(raw.path)
  if (!id || raw.origin !== 'agent') return null
  const rules = list(raw.rules).flatMap((r): LibrarySkillRule[] => {
    const w = (r ?? {}) as WireRule
    const tag = text(w.tag).toLowerCase()
    return isRuleWord(tag) && text(w.text) ? [{ fn: text(w.function), tag, text: text(w.text) }] : []
  })
  return {
    id,
    name: text(raw.title) || text(raw.name) || id,
    functions: list(raw.functions).map(text).filter(Boolean),
    ruleCount: Math.max(whole(raw.rule_count, rules.length), rules.length),
    rules,
    version: whole(raw.version, 0) >= 1 ? `v${whole(raw.version, 0)}` : null,
    madeBy: madeByOf(raw.made_by),
    reused: whole(raw.reused, 0),
    mtime: stamp(raw.mtime),
    trial: trialOf(raw),
  }
}

/** A workflow skill's standing, only when the server sent one of the three it lists: a skill of rules, or an unknown status, has none. */
function trialOf(raw: WireItem): SkillTrial | null {
  if (raw.status !== 'provisional' && raw.status !== 'proven' && raw.status !== 'dropped') return null
  const from = raw.from === 'written' || raw.from === 'internet' || raw.from === 'rewrite' ? raw.from : null
  const used = whole(raw.used, 0)
  const dropped = raw.status === 'dropped'
  return {
    status: raw.status,
    description: text(raw.description),
    used,
    passed: Math.min(whole(raw.passed, 0), used),
    ready: raw.ready === true && !dropped,
    from,
    fromSource: from === 'internet' ? text(raw.from_source) || null : null,
    need: from === 'written' ? text(raw.need) || null : null,
    why: dropped ? text(raw.why) || null : null,
    testCommand: raw.ready === true && !dropped ? text(raw.test_command) || null : null,
    waiting: raw.status === 'provisional' && raw.ready !== true ? text(raw.waiting) || null : null,
    versionUsed: Math.min(whole(raw.version_used, used), used),
    versionPassed: Math.min(whole(raw.version_passed, 0), whole(raw.version_used, used)),
    replayVersion: raw.ready === true && whole(raw.replay_version, 0) >= 1 ? whole(raw.replay_version, 0) : null,
    replayWorkflow: raw.ready === true ? text(raw.replay_workflow) || null : null,
    testShell: raw.ready === true ? text(raw.test_shell) || null : null,
  }
}

function mapPage<T>(raw: WirePage, fromItem: (r: WireItem) => T | null, asked: { offset: number; limit: number }, filter: string): LibraryPage<T> {
  const c = raw.counts ?? {}
  const items = list(raw.items).flatMap((r) => {
    const mapped = fromItem((r ?? {}) as WireItem)
    return mapped === null ? [] : [mapped]
  })
  return {
    filter,
    items,
    total: whole(raw.total, items.length),
    offset: whole(raw.offset, asked.offset),
    limit: whole(raw.limit, asked.limit),
    counts: {
      base: whole(c.base, NO_COUNTS.base),
      starter: whole(c.starter, NO_COUNTS.starter),
      agent: whole(c.agent, NO_COUNTS.agent),
      all: typeof c.all === 'number' ? whole(c.all, 0) : null,
      hiddenMock: whole(c.hidden_mock, NO_COUNTS.hiddenMock),
      unverified: whole(c.unverified, NO_COUNTS.unverified),
    },
  }
}

/** One page of templates. */
export async function fetchTemplates(req: Omit<LibraryRequest, 'kind'>): Promise<LibraryPage<LibraryTemplate>> {
  const raw = await api.get<WirePage>(libraryUrl({ ...req, kind: 'template' }))
  return mapPage(raw, mapTemplate, req, filterKeyOf(req.origins ?? [], req.q ?? ''))
}

/** One page of skills (an agent made each one; today the server lists none). */
export async function fetchSkills(req: Omit<LibraryRequest, 'kind' | 'origins'>): Promise<LibraryPage<LibrarySkill>> {
  const raw = await api.get<WirePage>(libraryUrl({ ...req, kind: 'skill' }))
  return mapPage(raw, mapSkill, req, filterKeyOf([], req.q ?? ''))
}
