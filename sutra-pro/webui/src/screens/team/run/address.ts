import type { RunTab, RunView, SideName } from '../RunContext'

const TABS: readonly string[] = ['result', 'map', 'page', 'plan', 'files']
const SIDES: readonly string[] = ['chat', 'activity', 'decisions', 'earlier', 'workflow', 'agent']
/** `side=off`: the column at the right is folded away. Without the word the chat stands there. */
const FOLDED = 'off'
const NAME = /^[A-Za-z0-9_.:-]{1,80}$/

export interface Facts {
  /** The views this run has. */
  tabs: readonly RunTab[]
  /** The design documents of the run by their kind ("prd" is "site/prd.md"). */
  docs: ReadonlyArray<{ kind: string; md: string }>
  /** There is room for the column at the right without being asked for it. */
  wide: boolean
}

/** Where the page stands, read from its address. Links of before keep leading to the same thing: "how" is the plan, "digest" the result, "doc-hld" that
 *  document among the files, `chat=1` and `agent=` the column at the right, and `agent=all` the plan, which names every builder. */
export function readView(q: URLSearchParams, { tabs, docs, wide }: Facts): RunView {
  const asked = q.get('tab') ?? '', agent = q.get('agent') ?? '', doc = /^doc-(.+)$/.exec(asked)?.[1]
  const moved = { how: 'plan', digest: 'result' }[asked] ?? (doc ? 'files' : agent === 'all' && !asked ? 'plan' : asked)
  const first = tabs.includes('result') ? 'result' : 'map'
  const tab = (TABS.includes(moved) && tabs.includes(moved as RunTab) ? moved : first) as RunTab
  const side = q.get('side') ?? ''
  const at = { tab, at: q.get('at') ?? '', through: q.get('through') === '1', file: q.get('file') ?? (doc ? (docs.find((d) => d.kind === doc)?.md ?? `site/${doc}.md`) : '') }
  if (side === FOLDED) return { ...at, side: '', of: '' }
  if (SIDES.includes(side)) return { ...at, side: side as SideName, of: q.get('of') ?? '' }
  if (q.get('chat') === '1') return { ...at, side: 'chat', of: '' }
  if (agent && agent !== 'all' && NAME.test(agent)) return { ...at, side: 'agent', of: agent }
  return { ...at, side: wide ? 'chat' : '', of: '' }
}

/** The address of `view`: only what differs from the start, in a fixed order, so one place has one address. A saved run stays named. */
export function writeView(q: URLSearchParams, view: RunView, wide: boolean): URLSearchParams {
  const next = new URLSearchParams()
  const put = (key: string, value: string): void => {
    if (value) next.set(key, value)
  }
  put('run', q.get('run') ?? '')
  put('tab', view.tab)
  put('at', view.at)
  put('through', view.through ? '1' : '')
  put('side', view.side === '' ? (wide ? FOLDED : '') : view.side === 'chat' && wide ? '' : view.side)
  put('of', view.side === '' || view.side === 'chat' ? '' : view.of)
  put('file', view.tab === 'files' ? view.file : '')
  return next
}
