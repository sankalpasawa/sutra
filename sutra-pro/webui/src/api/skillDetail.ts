/** One workflow skill, whole, for the Library: its versions, the builds that read it and how they went (GET /api/vault/skill?name=, skill-detail/1,
 *  sutra_app/orchestrator/vault/skill_detail.py). Pure mapping plus two reads; a read needs no token. */
import { api } from './client'
import { mapSkill } from './libraryItems'
import type { LibrarySkill } from './libraryItems'

export interface SkillMaker {
  run: string
  /** Null when this computer no longer lists the run (then it is not linked). */
  team: string | null
  workflow: string | null
  workflowName: string | null
}
export interface SkillVersion {
  version: number
  at: string | null
  /** The Vault path of its text; null when the text is gone. */
  path: string | null
  from: 'written' | 'internet' | 'rewrite' | null
  madeBy: SkillMaker | null
}
export interface SkillUse extends SkillMaker {
  at: string | null
  version: number | null
  passed: boolean
  attempts: number | null
  /** What the builder wrote down about the skill. */
  notes: string[]
}
export interface SkillDetail {
  skill: LibrarySkill
  versions: SkillVersion[]
  uses: SkillUse[]
  useTotal: number
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(obj) : [])
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null)
const maker = (r: Raw): SkillMaker | null => (str(r.run) ? { run: str(r.run)!, team: str(r.team), workflow: str(r.workflow), workflowName: str(r.workflow_name) } : null)

export function mapSkillDetail(raw: unknown): SkillDetail | null {
  const r = obj(raw)
  const skill = mapSkill(r)
  if (!skill) return null
  const uses = list(r.uses).flatMap((u): SkillUse[] => {
    const by = maker(u)
    return by ? [{ ...by, at: str(u.at), version: int(u.version), passed: u.passed === true, attempts: int(u.attempts), notes: (Array.isArray(u.notes) ? u.notes : []).flatMap((n) => str(n) ?? []) }] : []
  })
  return {
    skill,
    versions: list(r.versions).flatMap((v): SkillVersion[] => {
      const n = int(v.version)
      const from = v.from === 'written' || v.from === 'internet' || v.from === 'rewrite' ? v.from : null
      return n ? [{ version: n, at: str(v.at), path: str(v.path), from, madeBy: maker(obj(v.made_by)) }] : []
    }),
    uses,
    useTotal: int(r.use_total) ?? uses.length,
  }
}

/** The skill of that name; an ApiError with status 404 when the Library lists none, or lists a skill of rules, which has no record of builds. */
export async function fetchSkillDetail(name: string): Promise<SkillDetail | null> {
  return mapSkillDetail(await api.get<unknown>(`/api/vault/skill?name=${encodeURIComponent(name)}`))
}

/** The text of a version, as its builder read it. */
export async function fetchSkillText(path: string): Promise<string> {
  const doc = obj(await api.get<unknown>(`/api/vault/doc?path=${encodeURIComponent(path)}`))
  return typeof doc.content === 'string' ? doc.content : ''
}
