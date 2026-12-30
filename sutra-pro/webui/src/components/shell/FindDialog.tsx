import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/Icon'
import { Mark } from '../ui/Mark'
import { Kbd } from '../ui/controls'
import { chatHitHref } from '../chat/hitlink'
import { primaryNav, settingsNav } from './nav'
import { rowOfTeam } from './projectRows'
import type { ProjectRow } from './projectRows'
import { useFind } from '../../hooks/useFind'
import { useSectionsStore } from '../../hooks/useSections'
import { findWords, isArchivedTeam, nameMatches } from '../../api/sections'
import { fetchLimits } from '../../api/limits'
import type { TeamRow } from '../../api/orgTeams'
import type { VaultHit } from '../../api/vault'
import { Marked } from '../ui/Marked'
import { moneyCell, moneyLimit } from '../../lib/money'
import { RECENT_KEY, readIds } from '../../lib/recent'
import { baseName } from '../../lib/files'
import { teamRoute, vaultRoute } from '../../lib/routes'
import { clock, day } from '../../lib/when'
import { ENGINE_GROUPS } from '../../lib/engineGroups'

interface Hit {
  key: string
  sign: ReactNode
  head: string
  sub: string
  to: string
  /** What the page it opens is given (the words of a new project). */
  state?: { say: string }
  /** It was found for the words before: it is dim, and cannot be chosen. */
  old?: boolean
}
interface Group {
  name: string
  hits: Hit[]
}

const USAGE = '/settings?group=usage'
const ENGINE = '/settings?group=engine'
const FIRST = new Set(['/attention', USAGE, ENGINE])
const sign = (icon: IconName): ReactNode => <Icon name={icon} size={15} />
const project = (r: ProjectRow): Hit => ({ key: r.id, sign: <Mark state={r.state} size={15} />, head: r.name, sub: r.word.charAt(0).toLowerCase() + r.word.slice(1), to: r.to })
/** Every line of Settings, each on its page. */
const LINES: ReadonlyArray<Hit> = settingsNav.flatMap((g) =>
  g.pages.flatMap((p) => [...(p.lines ?? []), ...(p.to === ENGINE ? ENGINE_GROUPS.flatMap((e) => e.fields.map((f) => f.label)) : [])].map((line) => ({ key: `${p.to} ${line}`, sign: sign(p.icon), head: line, sub: `${g.group}, ${p.label}`, to: p.to }))),
)
/** A note or a file of the Vault. A saved workflow is one too, and stands in its own group. */
const note = (h: VaultHit): Hit => {
  const file = h.kind === 'artifact' || h.kind === 'file'
  return { key: h.id, sign: sign(h.kind === 'template' ? 'work' : file ? 'file' : 'vault'), head: h.title, sub: h.kind === 'template' ? h.where || 'A saved workflow, in the Library' : [!file && 'Vault', h.where || 'the whole company', day(h.at)].filter(Boolean).join(', '), to: vaultRoute({ note: h.id }) }
}

/** One window that finds anything (Ctrl K on every page): the owner's projects at once, then what the server finds in the whole company, in its
 *  chats (GET /api/find), in the Vault (GET /api/vault/search) and among the files of finished work, the pages of the app, and a new project with the words that were typed. What the
 *  owner chose stays chosen wherever its row moves, and Enter opens nothing that a row found a moment later would stand above: it waits for it. */
export function FindDialog({ teams, plans = [], waiting, onClose }: { teams: TeamRow[]; plans?: ReadonlyArray<ProjectRow>; waiting: number; onClose: () => void }): ReactElement {
  const find = useFind()
  const { doc } = useSectionsStore()
  const navigate = useNavigate()
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  // the row that was chosen, by its key; '' is the first one
  const [pick, setPick] = useState('')
  const [entered, setEntered] = useState(false) // Enter was pressed before the answer was there
  const [spent, setSpent] = useState('')
  const text = find.query.trim()
  const words = useMemo(() => findWords(find.query), [find.query])
  useEffect(() => {
    let alive = true
    fetchLimits().then(
      ({ spend }) => alive && setSpent(`${moneyCell(spend.spent)}${spend.limit ? ` of ${moneyLimit(spend.limit)}` : ''} this month`),
      () => undefined, // without it the line says where the page is
    )
    return () => {
      alive = false
    }
  }, [])

  const groups = useMemo((): Group[] => {
    const all = [...teams.map((t) => ({ ...rowOfTeam(t), ...(isArchivedTeam(doc, t.id) ? { word: 'In the archive' } : {}) })), ...plans]
    const pages: Hit[] = [
      { key: '/attention', sign: sign('bell'), head: 'Attention', sub: waiting ? `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you` : 'nothing needs you', to: '/attention' },
      ...primaryNav.map((p) => ({ key: p.to, sign: sign(p.icon), head: p.label, sub: 'Page', to: p.to })),
      ...settingsNav.flatMap((g) => g.pages.map((p) => ({ key: p.to, sign: sign(p.icon), head: p.label, sub: (p.to === USAGE && spent) || (p.to === ENGINE ? 'how the teams work' : g.group), to: p.to }))),
    ]
    if (words.length === 0) {
      const lately = readIds(RECENT_KEY).flatMap((id) => all.filter((t) => t.id === id)), apart = all.filter((t) => !plans.some((p) => p.inside?.includes(t.to)))
      return [
        { name: lately.length ? 'Opened lately' : 'Projects', hits: (lately.length ? lately : apart).slice(0, 4).map(project) },
        { name: 'Go to', hits: pages.filter((p) => FIRST.has(p.key)) },
        { name: 'Do', hits: [{ key: 'new', sign: sign('plus'), head: 'New project', sub: 'say what you want', to: '/' }] },
      ]
    }
    const mine = all.filter((t) => nameMatches(t.name, words))
    const found = find.result, old = find.searching
    const more = (found?.teams ?? []).filter((t) => t.route && !mine.some((m) => m.id === t.teamId))
    const extra = new Map(settingsNav.flatMap((g) => g.pages.map((p) => [p.to, `${p.label} ${p.words}`] as const)))
    const said = (at: string): string => (day(at) ? `, ${day(at)} at ${clock(at)}` : '')
    return [
      { name: 'Projects', hits: [...mine.map(project), ...more.map((t) => ({ key: t.nodeId, sign: sign('users'), head: t.label, sub: t.why, to: t.route ?? '/', old }))] },
      { name: 'Workflows', hits: find.notes.filter((h) => h.kind === 'template').map((h) => ({ ...note(h), old })) },
      {
        name: 'Notes and files',
        hits: [
          ...find.notes.filter((h) => h.kind !== 'template').map((h) => ({ ...note(h), old })),
          ...find.files.map(({ of, path }) => ({ key: `${of.run} ${path}`, sign: sign('file'), head: baseName(path), sub: [of.teamName, day(of.endedAt) && `work of ${day(of.endedAt)}`].filter(Boolean).join(', '), to: teamRoute(of.team, { file: path, run: of.run, tab: 'files' }), old })),
        ],
      },
      { name: 'In chats', hits: (found?.chats ?? []).map((c) => ({ key: `${c.sessionId}:${c.messageId}`, sign: sign('msg'), head: c.snippet ? `“${c.snippet}”` : c.title, sub: `${c.mine ? 'you, ' : ''}${c.title}${c.older ? ', an older chat' : ''}${said(c.at)}`, to: chatHitHref(c.sessionId, c.messageId), old })) },
      { name: 'Go to', hits: [...pages.filter((p) => nameMatches(extra.get(p.key) ?? p.head, words)), ...LINES.filter((l) => nameMatches(l.head, words))] },
      { name: 'Do', hits: [{ key: 'new', sign: sign('plus'), head: `Start a new project with “${text}”`, sub: `opens Start with ${words.length === 1 ? 'this word' : 'these words'} in the box`, to: '/', state: { say: text } }] },
    ]
  }, [teams, plans, doc, waiting, spent, words, text, find.result, find.notes, find.files, find.searching])

  const shown = groups.filter((g) => g.hits.length > 0)
  const hits = shown.flatMap((g) => g.hits).filter((h) => !h.old)
  const n = hits.length - 1 // "Start a new project" is an offer, not a find
  // a project of that name is the first of the list, whatever the server finds; every other row may still get one above it
  const sure = !find.searching || (shown[0]?.name === 'Projects' && !shown[0].hits[0].old)
  const chosen = hits.find((h) => h.key === pick) ?? (sure ? hits[0] : undefined)

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [chosen?.key])

  const open = (hit: Hit): void => {
    onClose()
    navigate(hit.to, hit.state ? { state: hit.state } : undefined)
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (chosen) open(chosen)
      else setEntered(true)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const at = chosen ? hits.indexOf(chosen) : e.key === 'ArrowDown' ? -1 : 0
      setPick(hits[(at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length].key)
    }
  }
  // the answer to an Enter that came before it: what was found opens; an offer waits for an Enter of its own
  useEffect(() => {
    if (!entered || find.searching) return
    setEntered(false)
    if (n > 0) open(hits[0])
  })

  const count = n === 0 ? 'Nothing found' : `${n} found${find.more ? ', and more: add a word' : ''}`
  return (
    <Dialog title="Find" bare width={640} onClose={onClose}>
      <div className="fd-box">
        <Icon name="search" size={18} />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={chosen ? `${listId}-${hits.indexOf(chosen)}` : undefined}
          aria-label="Find anything"
          placeholder="Find anything, or say what you want to do"
          value={find.query}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            find.setQuery(e.target.value)
            setPick('')
            setEntered(false)
          }}
          onKeyDown={keys}
        />
        <Kbd>Esc</Kbd>
      </div>
      <div className="fd-list" id={listId} role="listbox" aria-label="Found" ref={list}>
        {shown.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}>
            <div className="k-grp">{g.name}</div>
            {g.hits.map((hit) => (
              <div
                key={hit.key}
                id={hit.old ? undefined : `${listId}-${hits.indexOf(hit)}`}
                role="option"
                aria-selected={hit === chosen}
                aria-disabled={hit.old || undefined}
                className="fd-row"
                onPointerMove={() => !hit.old && setPick(hit.key)}
                onClick={() => !hit.old && open(hit)}
              >
                {hit.sign}
                <span className="k-gr">
                  <span className="k-ell">
                    <Marked text={hit.head} words={g.name === 'Do' ? [] : words} />
                  </span>
                  {hit.sub && (
                    <small className="k-ell">
                      <Marked text={hit.sub} words={words} />
                    </small>
                  )}
                </span>
                {hit === chosen && <Kbd>Enter</Kbd>}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="fd-foot">
        <span className="k-gr" role="status">
          {find.searching ? 'Looking…' : words.length === 0 ? 'Projects, workflows, notes, files, chats, settings' : find.missed ? (n === 0 && find.blind ? find.missed : `${count}. ${find.missed}`) : count}
        </span>
        <Kbd>↑</Kbd> <Kbd>↓</Kbd> choose
        {words.length > 0 && (
          <span className="fd-any">
            <Kbd>Ctrl K</Kbd> opens this anywhere
          </span>
        )}
      </div>
    </Dialog>
  )
}
