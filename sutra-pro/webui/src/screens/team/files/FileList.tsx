import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import { FindBox, Tag } from '../../../components/ui/controls'
import { GroupHead } from '../../../components/ui/lists'
import { testsLine } from '../../../api/teamDocs'
import { fileKind } from '../../../lib/files'
import { filesOf, isFolder } from './fileTree'
import type { FileTree, Folder, TreeFile } from './fileTree'
import type { RunFiles } from './useRunFiles'

/** What the list can open besides the files of the run. */
export const TESTS = ':tests'
export const QUESTIONS = ':questions'
export const YOURS = ':you/'

const PAPERS = 'papers', RECORDS = 'records'
const signOf = (path: string): IconName => (fileKind(path) === 'image' ? 'image' : 'file')

/** What the list shows: the files, and what else can be opened from it. `open` is the name an entry has in the address. */
export interface Listed {
  tree: FileTree
  yours: Array<{ open: string; name: string; used: boolean }>
  about: Array<{ open: string; name: string; sign: IconName; end: ReactNode }>
  /** Files of your own folder that a project changed, by the team that did. The record has their names, so they are read here and not opened. */
  changed?: ReadonlyArray<{ id: string; name: string; files: readonly string[]; more: number }>
}
export const listOf = ({ tree, yours, tests, questions }: RunFiles): Listed => ({
  tree,
  yours: yours.map((f) => ({ open: YOURS + f.id, name: f.name, used: f.enabled })),
  about: [
    ...(tests ? [{ open: TESTS, name: 'Tests', sign: 'check' as const, end: testsLine(tests) }] : []),
    ...(questions.length > 0 ? [{ open: QUESTIONS, name: 'Asked in the team', sign: 'msg' as const, end: questions.length }] : []),
  ],
})

/** The files of a run in groups: what the team made, part by part, the plan on paper, what the run wrote down, and what came from you. `by`: the head
 *  over the first group. `at`: a folder that is open from the start. */
export function FileList({ files: { tree, yours, about, changed = [] }, open, onOpen, by = 'Made by the team', at = '' }: { files: Listed; open: string; onOpen: (file: string) => void; by?: string; at?: string }): ReactElement {
  const [find, setFind] = useState('')
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  const word = find.trim().toLowerCase()
  const fits = (f: TreeFile): boolean => word === '' || `${f.path} ${f.name} ${f.by?.tag ?? ''} ${f.by?.name ?? ''}`.toLowerCase().includes(word)
  const touched = changed.map((t) => ({ ...t, files: t.files.filter((p) => p.toLowerCase().includes(word)) })).filter((t) => t.files.length > 0)
  const mine = yours.filter((f) => f.name.toLowerCase().includes(word))
  const parts = tree.made.some(isFolder)
  const made = filesOf(tree.made).filter(fits)
  const papers = tree.papers.filter(fits)

  // the folder of the open file is open from the start; a press turns it
  const isOpen = (f: Folder): boolean => word !== '' || (f.id === at || f.files.some((x) => x.path === open)) !== turned.has(f.id)
  const turn = (id: string): void =>
    setTurned((was) => {
      const now = new Set(was)
      if (!now.delete(id)) now.add(id)
      return now
    })
  const row = (f: TreeFile, sign?: IconName): ReactElement => (
    <Row key={f.path} name={f.name} title={f.title ?? f.path} sign={sign} on={f.path === open} onOpen={() => onOpen(f.path)}>
      {f.yours && <Tag>yours</Tag>}
      {(f.by?.state === 'live' || f.by?.state === 'bad') && <Mark state={f.by.state} size={14} />}
      {f.by && <span title={f.by.name}>{f.by.tag}</span>}
    </Row>
  )
  const folder = (f: Folder): ReactNode => {
    const inside = f.files.filter(fits)
    if (inside.length === 0) return null
    const shown = isOpen(f)
    return (
      <div key={f.id}>
        <button type="button" className="rf-row" aria-expanded={shown} onClick={() => turn(f.id)}>
          <Icon name={shown ? 'down' : 'right'} size={14} />
          <span className="k-gr k-ell">{f.name}</span>
          <span className="rf-end k-num">{inside.length}</span>
        </button>
        {shown && <div className="rf-in">{inside.map((x) => row(x))}</div>}
      </div>
    )
  }

  return (
    <nav className="rf-list" aria-label="Files">
      <FindBox label="Find a file" value={find} onChange={setFind} />
      <div className="rf-groups">
        <GroupHead n={made.length}>{by}</GroupHead>
        {tree.made.map((x) => (isFolder(x) ? folder(x) : fits(x) && row(x, parts ? undefined : signOf(x.path))))}
        {made.length === 0 && <p className="rf-none">{word ? 'No file fits.' : 'Nothing yet.'}</p>}
        {parts && folder({ id: PAPERS, name: 'Plan papers', files: tree.papers })}
        {!parts && papers.length > 0 && (
          <>
            <GroupHead n={papers.length}>Plan papers</GroupHead>
            {papers.map((f) => row(f, 'note'))}
          </>
        )}
        {touched.length > 0 && (
          <>
            <GroupHead n={touched.reduce((n, t) => n + t.files.length + t.more, 0)}>Changed in your folder</GroupHead>
            {touched.map((t) => {
              const id = `changed ${t.id}`, shown = word !== '' || turned.has(id)
              return (
                <div key={id}>
                  <button type="button" className="rf-row" aria-expanded={shown} onClick={() => turn(id)}>
                    <Icon name={shown ? 'down' : 'right'} size={14} />
                    <span className="k-gr k-ell">{t.name}</span>
                    <span className="rf-end k-num">{t.files.length + t.more}</span>
                  </button>
                  {shown && (
                    <ul className="rf-in rf-names" aria-label={`What ${t.name} changed`}>
                      {t.files.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                      {t.more > 0 && <li className="k-m">{`and ${t.more} more, which its record does not name`}</li>}
                    </ul>
                  )}
                </div>
              )
            })}
          </>
        )}
        {mine.length > 0 && (
          <>
            <GroupHead n={mine.length}>From you</GroupHead>
            {mine.map((f) => (
              <Row key={f.open} name={f.name} sign={signOf(f.name)} on={open === f.open} onOpen={() => onOpen(f.open)}>
                {!f.used && 'not used'}
              </Row>
            ))}
          </>
        )}
        {word === '' && (about.length > 0 || tree.records.length > 0) && (
          <>
            <GroupHead>About the work</GroupHead>
            {about.map((a) => (
              <Row key={a.open} name={a.name} sign={a.sign} on={open === a.open} onOpen={() => onOpen(a.open)}>
                {a.end}
              </Row>
            ))}
          </>
        )}
        {folder({ id: RECORDS, name: 'Records of the run', files: tree.records })}
      </div>
    </nav>
  )
}

function Row({ name, title, sign, on, onOpen, children }: { name: string; title?: string; sign?: IconName; on: boolean; onOpen: () => void; children?: ReactNode }): ReactElement {
  return (
    <button type="button" className={`rf-row${on ? ' on' : ''}`} title={title} aria-current={on || undefined} onClick={onOpen}>
      {sign && <Icon name={sign} size={14} />}
      <span className="k-gr k-ell">{name}</span>
      <span className="rf-end">{children}</span>
    </button>
  )
}
