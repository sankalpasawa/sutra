import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/Icon'
import { Mark } from '../ui/Mark'
import { Kbd } from '../ui/controls'
import { primaryNav, settingsNav } from './nav'
import { teamState } from './teamState'
import { useFind } from '../../hooks/useFind'
import { findWords, nameMatches } from '../../api/sections'
import type { TeamRow } from '../../api/orgTeams'
import { teamRoute } from '../../lib/routes'
import { RECENT_KEY, readIds } from '../../lib/startPrefs'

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

const sign = (icon: IconName): ReactNode => <Icon name={icon} size={14} />
const team = (t: TeamRow): Hit => ({ key: t.id, sign: <Mark state={teamState(t)} size={14} />, head: t.name, sub: t.purpose || t.word, to: teamRoute(t.id) })

/** The words of the search inside a line, marked. */
function Marked({ text, words }: { text: string; words: string[] }): ReactElement {
  if (words.length === 0) return <>{text}</>
  const at = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return <>{text.split(at).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>
}

/** One window that finds anything (Ctrl K on every page): the owner's projects at once, then what the server finds in the whole company and in
 *  its chats (GET /api/find), the pages of the app, and a new project with the words that were typed. */
export function FindDialog({ teams, waiting, onClose }: { teams: TeamRow[]; waiting: number; onClose: () => void }): ReactElement {
  const find = useFind()
  const navigate = useNavigate()
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const text = find.query.trim()
  const words = useMemo(() => findWords(find.query), [find.query])

  const groups = useMemo((): Group[] => {
    const pages: Hit[] = [
      { key: 'attention', sign: sign('bell'), head: 'Attention', sub: waiting ? `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you` : 'nothing needs you', to: '/attention' },
      ...primaryNav.map((p) => ({ key: p.to, sign: sign(p.icon), head: p.label, sub: 'Page', to: p.to })),
      ...settingsNav.flatMap((g) => g.pages.map((p) => ({ key: p.to, sign: sign(p.icon), head: p.label, sub: g.group, to: p.to }))),
    ]
    if (words.length === 0) {
      const lately = readIds(RECENT_KEY).flatMap((id) => teams.filter((t) => t.id === id))
      return [
        { name: lately.length ? 'Opened lately' : 'Projects', hits: (lately.length ? lately : teams).slice(0, 4).map(team) },
        { name: 'Go to', hits: pages.filter((p) => p.key === 'attention' || p.head === 'Usage and limits' || p.head === 'Engine') },
        { name: 'Do', hits: [{ key: 'new', sign: sign('plus'), head: 'New project', sub: 'say what you want', to: '/' }] },
      ]
    }
    const mine = teams.filter((t) => nameMatches(t.name, words))
    const found = find.result
    const more = (found?.teams ?? []).filter((t) => t.route && !mine.some((m) => m.id === t.teamId))
    const extra = new Map(settingsNav.flatMap((g) => g.pages.map((p) => [p.to, `${p.label} ${p.words}`] as const)))
    return [
      { name: 'Projects', hits: [...mine.map(team), ...more.map((t) => ({ key: t.teamId, sign: sign('users'), head: t.label, sub: t.why, to: t.route ?? '/' }))] },
      { name: 'In chats', hits: (found?.chats ?? []).map((c) => ({ key: c.sessionId, sign: sign('msg'), head: c.snippet || c.title, sub: c.older ? `${c.title}, an older chat` : c.title, to: `/chat/${encodeURIComponent(c.sessionId)}` })) },
      { name: 'Go to', hits: pages.filter((p) => nameMatches(extra.get(p.key) ?? p.head, words)) },
      { name: 'Do', hits: [{ key: 'new', sign: sign('plus'), head: `Start a new project with “${text}”`, sub: 'opens Start with these words in the box', to: '/', state: { say: text } }] },
    ]
  }, [teams, waiting, words, text, find.result])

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
          {find.status === 'searching' ? 'Looking…' : find.status === 'error' ? find.error : words.length === 0 ? 'Projects, chats, pages, settings' : n === 0 ? 'Nothing found' : `${n} found${find.result?.truncated ? ', and more: add a word' : ''}`}
        </span>
        <Kbd>↑</Kbd> <Kbd>↓</Kbd> choose
      </div>
    </Dialog>
  )
}
