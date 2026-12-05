// The baseline file's shape. `baseline.json` lists the findings the audit accepts today, each with the task that owns
// getting rid of it: `{ route, rule, selector, reason, task }`. The subtraction itself (and "an entry that no longer
// fires fails the run") is applyBaseline in rules.mjs; this file only says what a well-formed entry is, so a typo or a
// half-written entry fails loudly instead of silently accepting nothing.

import { RULE_IDS } from './rules.mjs'

const FIELDS = ['route', 'rule', 'selector', 'reason', 'task']

/** Every problem with `entries` as a list of sentences; an empty list means the baseline is well formed. */
export function validateBaseline(entries) {
  if (!Array.isArray(entries)) return ['baseline.json must be a JSON array']
  const problems = []
  const seen = new Set()
  entries.forEach((e, i) => {
    const at = `entry ${i}`
    if (e === null || typeof e !== 'object') {
      problems.push(`${at} is not an object`)
      return
    }
    for (const f of FIELDS) {
      if (typeof e[f] !== 'string' || e[f].trim() === '') problems.push(`${at} has no ${f}`)
    }
    for (const k of Object.keys(e)) if (!FIELDS.includes(k)) problems.push(`${at} has an unknown field ${k}`)
    if (typeof e.rule === 'string' && e.rule.trim() !== '' && !RULE_IDS.includes(e.rule)) problems.push(`${at} names rule "${e.rule}", which does not exist`)
    if (typeof e.route === 'string' && e.route.trim() !== '' && !e.route.startsWith('/')) problems.push(`${at} route "${e.route}" is not a hash route`)
    const key = `${e.route}|${e.rule}|${e.selector}`
    if (seen.has(key)) problems.push(`${at} repeats ${key}`)
    seen.add(key)
  })
  return problems
}
