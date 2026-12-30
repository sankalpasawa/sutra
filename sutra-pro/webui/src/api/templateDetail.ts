/** One template, whole, for the Library's detail page (D805):
 *
 *    GET /api/vault/template?entry=<name>@<N>[&family=library/<artifact>/<section>/<slug>]
 *      sutra_app/orchestrator/vault/template_detail.py `template_detail` -> template-detail/1 | 404 not_found
 *
 *  Asked for one template at a time, when its page opens: the grid never asks for this. Pure mapping plus one read; a read needs no token. */
import { api } from './client'
import type { LibraryOrigin } from './libraryItems'

export type TemplateAction = 'created' | 'reused' | 'extended' | 'generic' | 'not recorded'
export type ChecksWord = 'passed' | 'failed' | 'not finished' | 'not recorded'

export interface TemplateField {
  name: string
  type: string
  required: boolean
  description: string | null
  /** The values the field allows; null when it allows any. */
  allowed: string[] | null
  /** 0 for the template's own field, 1 for a field of the object a field holds, and so on. */
  depth: number
  /** A built-in generic's section the field is in; null for a template of one section. */
  section: string | null
}

export interface TemplateRule {
  text: string
  type: string | null
  fields: string[]
  from: 'generic' | 'this template'
}

export interface TemplateChanges {
  fieldsAdded: string[]
  fieldsRemoved: string[]
  rulesAdded: string[]
  rulesRemoved: string[]
  /** Fields whose allowed values changed. */
  valuesChanged: string[]
}

export interface TemplateVersionRow {
  version: number
  origin: LibraryOrigin
  created: string | null
  madeBy: { run: string; workflow: string | null } | null
  /** What it changed against the version before it; null for the first. */
  changes: TemplateChanges | null
}

/** D819: one required field of a picked template, and how it fit the workflow. */
export interface ShapeFit {
  field: string
  /** need field: the section asked for it; fact word: a word of its name is in the facts; cited fact: Adaptation named the fact that holds it, and code found it (D819);
   *  declared output: it names a file, and the workflow declares that file (D882) */
  by: 'need field' | 'fact word' | 'cited fact' | 'declared output'
  words: string[]
  fact: string
  /** The declared file, for 'declared output' only. */
  output?: string
}

const FIT_BY = ['need field', 'fact word', 'cited fact', 'declared output'] as const

/** One recorded fit, as the server sent it; null when it names no field. */
export function toShapeFit(raw: unknown): ShapeFit | null {
  const x = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const s = (v: unknown): string => (typeof v === 'string' ? v : '')
  if (!s(x.field)) return null
  const by = FIT_BY.find((b) => b === x.by) ?? 'fact word'
  return { field: s(x.field), by, words: (Array.isArray(x.words) ? x.words : []).map(s).filter(Boolean), fact: s(x.fact), ...(by === 'declared output' ? { output: s(x.output) } : {}) }
}

export interface TemplateUse {
  run: string
  /** The team the run belongs to; null when this computer no longer lists the run (then it is not linked). */
  team: string | null
  date: string | null
  workflow: string | null
  workflowName: string | null
  action: TemplateAction
  reason: string | null
  version: number
  tooFewFacts: { facts: number; least: number } | null
  outputs: { name: string; exists: boolean }[]
  checks: ChecksWord
  /** The run that made the version it used: listed, never counted as a use (as the Library's card counts). */
  madeHere: boolean
  /** D819: who chose this template for the workflow; null for a use from before the choice. */
  chosenBy: 'adaptation' | 'code' | null
  /** D819: the picks code refused for this workflow, and why. */
  pickRejected: { template: string | null; why: string }[]
  /** D819: how each field the template requires fit the workflow: one it asked for, or the words of its facts that named it. */
  shapeFit: ShapeFit[]
}

export interface TemplateDetail {
  name: string
  family: string
  typeLabel: string
  /** `workflow`: a template of all files of one workflow; it has files and rules, and no fields. */
  kind: 'generic' | 'specialised' | 'workflow'
  origin: LibraryOrigin
  version: number
  latest: number
  business: string | null
  description: string | null
  /** D819: when a workflow should use it (the generator's line), and the part of the goal it builds. */
  useWhen: string | null
  /** What was missing when a run made it: why it was made, not what it gives. */
  missing: string | null
  role: string | null
  builtOn: { id: string; name: string | null; entry: string | null } | null
  maker: { run: string; workflow: string | null; date: string | null; team: string | null } | null
  summary: { fields: number; rules: number; uses: number; runs: number; lastUsed: string | null }
  fields: TemplateField[]
  /** The files a workflow template asks for, and what code cannot check about them. */
  files: { path: string; format: string | null }[]
  unchecked: string[]
  rules: TemplateRule[]
  versions: TemplateVersionRow[]
  uses: TemplateUse[]
  usesTotal: number
  /** Other templates of the same name (their `family`), when there are any: the page then says which one it shows. */
  sameName: string[]
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const opt = (v: unknown): string | null => str(v) || null
const whole = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : fallback)
const origin = (v: unknown): LibraryOrigin => (v === 'base' || v === 'starter' ? v : 'agent')
const ACTIONS: readonly TemplateAction[] = ['created', 'reused', 'extended', 'generic']
const CHECKS: readonly ChecksWord[] = ['passed', 'failed', 'not finished']
const strings = (v: unknown): string[] => list(v).map(str).filter(Boolean)

export function templateDetailUrl(entry: string, family?: string | null): string {
  return `/api/vault/template?entry=${encodeURIComponent(entry)}${family ? `&family=${encodeURIComponent(family)}` : ''}`
}

export function mapTemplateDetail(raw: unknown): TemplateDetail {
  const r = obj(raw)
  const s = obj(r.summary)
  const built = obj(r.built_on)
  const maker = obj(r.maker)
  return {
    name: str(r.name) || 'Template',
    family: str(r.family),
    typeLabel: str(r.type_label) || str(r.artifact).replace(/_/g, ' ') || 'template',
    kind: r.kind === 'generic' || r.kind === 'workflow' ? r.kind : 'specialised',
    origin: origin(r.origin),
    version: whole(r.version, 1),
    latest: whole(r.latest, whole(r.version, 1)),
    business: opt(r.business),
    description: opt(r.description),
    useWhen: opt(r.use_when),
    missing: opt(r.missing),
    role: opt(r.role),
    builtOn: str(built.id) ? { id: str(built.id), name: opt(built.name), entry: opt(built.entry) } : null,
    // only an agent-made template names its maker: a built-in example's seed run never happened on this computer (as on the grid's card)
    maker: origin(r.origin) === 'agent' && str(maker.run) ? { run: str(maker.run), workflow: opt(maker.workflow), date: opt(maker.date), team: opt(maker.team) } : null,
    summary: { fields: whole(s.fields, 0), rules: whole(s.rules, 0), uses: whole(s.uses, 0), runs: whole(s.runs, 0), lastUsed: opt(s.last_used) },
    fields: list(r.fields).map((f) => {
      const x = obj(f)
      return {
        name: str(x.name) || 'field',
        type: str(x.type) || 'string',
        required: x.required === true,
        description: opt(x.description),
        allowed: Array.isArray(x.allowed) ? strings(x.allowed) : null,
        depth: Math.min(whole(x.depth, 0), 6),
        section: opt(x.section),
      }
    }),
    files: list(r.files).flatMap((f0) => {
      const f = obj(f0)
      return str(f.path) ? [{ path: str(f.path), format: opt(f.format) }] : []
    }),
    unchecked: strings(r.unchecked),
    rules: list(r.rules).map((x0) => {
      const x = obj(x0)
      return { text: str(x.text) || 'A rule', type: opt(x.type), fields: strings(x.fields), from: x.from === 'generic' ? 'generic' : 'this template' }
    }),
    versions: list(r.versions).flatMap((v0): TemplateVersionRow[] => {
      const v = obj(v0)
      const n = whole(v.version, 0)
      if (n < 1) return []
      const m = obj(v.made_by)
      const c = v.changes && typeof v.changes === 'object' ? obj(v.changes) : null
      return [
        {
          version: n,
          origin: origin(v.origin),
          created: opt(v.created),
          madeBy: origin(v.origin) === 'agent' && str(m.run) ? { run: str(m.run), workflow: opt(m.workflow) } : null,
          changes: c
            ? {
                fieldsAdded: strings(c.fields_added),
                fieldsRemoved: strings(c.fields_removed),
                rulesAdded: strings(c.rules_added),
                rulesRemoved: strings(c.rules_removed),
                valuesChanged: strings(c.values_changed),
              }
            : null,
        },
      ]
    }),
    uses: list(r.uses).flatMap((u0): TemplateUse[] => {
      const u = obj(u0)
      if (!str(u.run)) return []
      const few = obj(u.too_few_facts)
      return [
        {
          run: str(u.run),
          team: opt(u.team),
          date: opt(u.date),
          workflow: opt(u.workflow),
          workflowName: opt(u.workflow_name),
          action: ACTIONS.includes(u.action as TemplateAction) ? (u.action as TemplateAction) : 'not recorded',
          reason: opt(u.reason),
          version: whole(u.version, 1),
          tooFewFacts: typeof few.facts === 'number' && typeof few.least === 'number' ? { facts: whole(few.facts, 0), least: whole(few.least, 0) } : null,
          outputs: list(u.outputs).flatMap((o0) => {
            const o = obj(o0)
            return str(o.name) ? [{ name: str(o.name), exists: o.exists === true }] : []
          }),
          checks: CHECKS.includes(u.checks as ChecksWord) ? (u.checks as ChecksWord) : 'not recorded',
          madeHere: u.made_here === true,
          chosenBy: u.chosen_by === 'adaptation' || u.chosen_by === 'code' ? u.chosen_by : null,
          pickRejected: list(u.pick_rejected).flatMap((x0) => {
            const x = obj(x0)
            return str(x.why) ? [{ template: opt(x.template), why: str(x.why) }] : []
          }),
          shapeFit: list(u.shape_fit).flatMap((x) => toShapeFit(x) ?? []),
        },
      ]
    }),
    usesTotal: whole(r.uses_total, list(r.uses).length),
    sameName: strings(r.same_name),
  }
}

/** The template the entry names; an ApiError with status 404 when no listed template has that name or version. */
export async function fetchTemplateDetail(entry: string, family?: string | null): Promise<TemplateDetail> {
  return mapTemplateDetail(await api.get<unknown>(templateDetailUrl(entry, family)))
}

/** "+2 fields: x, y · rules changed": what a version changed, in words; "First version" for the first. */
export function changeWords(c: TemplateChanges | null): string {
  if (c === null) return 'First version'
  const parts: string[] = []
  const n = (k: number, one: string): string => `${k} ${one}${k === 1 ? '' : 's'}`
  if (c.fieldsAdded.length) parts.push(`+${n(c.fieldsAdded.length, 'field')}: ${c.fieldsAdded.join(', ')}`)
  if (c.fieldsRemoved.length) parts.push(`−${n(c.fieldsRemoved.length, 'field')}: ${c.fieldsRemoved.join(', ')}`)
  if (c.valuesChanged.length) parts.push(`allowed values changed: ${c.valuesChanged.join(', ')}`)
  if (c.rulesAdded.length || c.rulesRemoved.length) parts.push('rules changed')
  return parts.length ? parts.join(' · ') : 'Wording only (no field, allowed value or rule changed)'
}
