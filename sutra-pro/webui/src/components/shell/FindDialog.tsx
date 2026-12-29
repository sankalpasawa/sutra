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
import { findWords, nameMatches } from '../../api/sections'
import { fetchLimits } from '../../api/settings'
import type { TeamRow } from '../../api/orgTeams'
import type { VaultHit } from '../../api/types'
import { RECENT_KEY, readIds } from '../../lib/recent'
import { clock, day } from '../../lib/when'

interface Hit {
  key: string
  sign: ReactNode
  head: string
  sub: string
  to: string
  /** What the page it opens is given (the words of a new project). */
  state?: { say: string }
}
interface Group {
  name: string
  hits: Hit[]
}

const USAGE = '/settings?group=usage'
const FIRST = new Set(['/attention', USAGE, '/settings?group=engine'])
const sign = (icon: IconName): ReactNode => <Icon name={icon} size={15} />
const project = (r: ProjectRow): Hit => ({ key: r.id, sign: <Mark state={r.state} size={15} />, head: r.name, sub: r.word, to: r.to })
/** A note or a file of the Vault. A saved workflow is one too, and stands in its own group. */
const note = (h: VaultHit): Hit => {
  const where = h.where.replace(' / ', ', ')
  const file = h.kind === 'artifact' || h.kind === 'file'
  return { key: h.id, sign: sign(h.kind === 'template' ? 'work' : file ? 'file' : 'vault'), head: h.title, sub: h.kind === 'template' ? where || 'A saved workflow, in the Library' : `${file ? '' : 'Vault, '}${where || 'the whole company'}`, to: `/vault?note=${encodeURIComponent(h.id)}` }
}

/** The words of the search inside a line, marked. */
function Marked({ text, words }: { text: string; words: string[] }): ReactElement {
  if (words.length === 0) return <>{text}</>
  const at = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return <>{text.split(at).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>
}

/** One window that finds anything (Ctrl K on every page): the owner's projects at once, then what the server finds in the whole company, in its
 *  chats (GET /api/find) and in the Vault (GET /api/vault/search), the pages of the app, and a new project with the words that were typed. */
export function FindDialog({ teams, plans = [], waiting, onClose }: { teams: TeamRow[]; plans?: ReadonlyArray<ProjectRow>; waiting: number; onClose: () => void }): ReactElement {
  const find = useFind()
  const navigate = useNavigate()
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const [spent, setSpent] = useState('')
  const text = find.query.trim()
  const words = useMemo(() => findWords(find.query), [find.query])
  useEffect(() => {
    let alive = true
    fetchLimits().then(
      ({ spend }) => alive && setSpent(`$${spend.spent.toFixed(2)}${spend.limit ? ` of $${spend.limit}` : ''} this month`),
      () => undefined, // without it the line says where the page is
    )
    return () => {
      alive = false
    }
  }, [])

  const groups = useMemo((): Group[] => {
    const all = [...teams.map(rowOfTeam), ...plans]
    const pages: Hit[] = [
      { key: '/attention', sign: sign('bell'), head: 'Attention', sub: waiting ? `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you` : 'nothing needs you', to: '/attention' },
      ...primaryNav.map((p) => ({ key: p.to, sign: sign(p.icon), head: p.label, sub: 'Page', to: p.to })),
      ...settingsNav.flatMap((g) => g.pages.map((p) => ({ key: p.to, sign: sign(p.icon), head: p.label, sub: (p.to === USAGE && spent) || (p.label === 'Engine' ? 'how the teams work' : g.group), to: p.to }))),
    ]
    if (words.length === 0) {
      const lately = readIds(RECENT_KEY).flatMap((id) => all.filter((t) => t.id === id))
      return [
        { name: lately.length ? 'Opened lately' : 'Projects', hits: (lately.length ? lately : all).slice(0, 4).map(project) },
        { name: 'Go to', hits: pages.filter((p) => FIRST.has(p.key)) },
        { name: 'Do', hits: [{ key: 'new', sign: sign('plus'), head: 'New project', sub: 'say what you want', to: '/' }] },
      ]
    }
    const mine = all.filter((t) => nameMatches(t.name, words))
    const found = find.result
    const more = (found?.teams ?? []).filter((t) => t.route && !mine.some((m) => m.id === t.teamId))
    const extra = new Map(settingsNav.flatMap((g) => g.pages.map((p) => [p.to, `${p.label} ${p.words}`] as const)))
    const said = (at: string): string => (day(at) ? `, ${day(at)} at ${clock(at)}` : '')
    return [
      { name: 'Projects', hits: [...mine.map(project), ...more.map((t) => ({ key: t.teamId, sign: sign('users'), head: t.label, sub: t.why, to: t.route ?? '/' }))] },
      { name: 'Workflows', hits: find.notes.filter((h) => h.kind === 'template').map(note) },
      { name: 'Notes and files', hits: find.notes.filter((h) => h.kind !== 'template').map(note) },
      { name: 'In chats', hits: (found?.chats ?? []).map((c) => ({ key: `${c.sessionId}:${c.messageId}`, sign: sign('msg'), head: c.snippet ? `“${c.snippet}”` : c.title, sub: `${c.title}${c.older ? ', an older chat' : ''}${said(c.at)}`, to: chatHitHref(c.sessionId, c.messageId) })) },
      { name: 'Go to', hits: pages.filter((p) => nameMatches(extra.get(p.key) ?? p.head, words)) },
      { name: 'Do', hits: [{ key: 'new', sign: sign('plus'), head: `Start a new project with “${text}”`, sub: `opens Start with ${words.length === 1 ? 'this word' : 'these words'} in the box`, to: '/', state: { say: text } }] },
    ]
  }, [teams, plans, waiting, spent, words, text, find.result, find.notes])

  const shown = groups.filter((g) => g.hits.length > 0)
  const hits = shown.flatMap((g) => g.hits)
  const chosen = Math.min(at, hits.length - 1)
  const n = hits.length - 1 // "Start a new project" is an offer, not a find

  useEffect(() => setAt(0), [text])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [chosen])

  const open = (hit: Hit | undefined): void => {
    if (!hit) return
    onClose()
    navigate(hit.to, hit.state ? { state: hit.state } : undefined)
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      open(hits[chosen])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setAt((chosen + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
    }
  }

  let i = -1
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
          aria-activedescendant={`${listId}-${chosen}`}
          aria-label="Find anything"
          placeholder="Find anything, or say what you want to do"
          value={find.query}
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => find.setQuery(e.target.value)}
          onKeyDown={keys}
        />
        <Kbd>Esc</Kbd>
      </div>
      <div className="fd-list" id={listId} role="listbox" aria-label="Found" ref={list}>
        {shown.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}>
            <div className="k-grp">{g.name}</div>
            {g.hits.map((hit) => {
              i += 1
              const mine = i
              return (
                <div key={hit.key} id={`${listId}-${mine}`} role="option" aria-selected={mine === chosen} className="fd-row" onPointerMove={() => setAt(mine)} onClick={() => open(hit)}>
                  {hit.sign}
                  <span className="k-gr">
                    <span className="k-ell">
                      <Marked text={hit.head} words={words} />
                    </span>
                    {hit.sub && (
                      <small className="k-ell">
                        <Marked text={hit.sub} words={words} />
                      </small>
                    )}
                  </span>
                  {mine === chosen && <Kbd>Enter</Kbd>}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <div className="fd-foot">
        <span className="k-gr" role="status">
          {find.status === 'searching' ? 'Looking…' : find.status === 'error' ? find.error : words.length === 0 ? 'Projects, workflows, notes, files, chats, settings' : n === 0 ? 'Nothing found' : `${n} found${find.result?.truncated ? ', and more: add a word' : ''}`}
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
