/** vaultCrumb.ts — the breadcrumb parts of a Vault note's filing. Pure.
 *
 *  The server sends OBJECTS (sutra_app/orchestrator/vault/tree.py:26-35): `department {ref,name}`,
 *  `run {id,title,status,task_id}`, `agent {name,agents}`. Older callers and fixtures send plain strings, so both
 *  are read. Anything that is not a non-empty string is skipped, and an object is NEVER stringified (that printed
 *  "[object Object] / [object Object]"). The caller joins the parts with ` / `. */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

function partOf(value: unknown, key: string): string {
  const v = isObj(value) ? value[key] : value
  return typeof v === 'string' ? v.trim() : ''
}

export function crumbParts(filing: unknown): string[] {
  if (!isObj(filing)) return []
  return [partOf(filing.department, 'name'), partOf(filing.run, 'title'), partOf(filing.agent, 'name')].filter((s) => s !== '')
}
