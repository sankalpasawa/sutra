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
import type { Folder, TreeFile } from './fileTree'
import type { RunFiles } from './useRunFiles'

/** What the list can open besides the files of the run. */
export const TESTS = ':tests'
export const QUESTIONS = ':questions'
export const YOURS = ':you/'

const PAPERS = 'papers', RECORDS = 'records'
const signOf = (path: string): IconName => (fileKind(path) === 'image' ? 'image' : 'file')

/** The files of a run in groups: what the team made, part by part, the plan on paper, what the run wrote down, and what came from you. */
export function FileList({ files: { tree, yours, tests, questions }, open, onOpen }: { files: RunFiles; open: string; onOpen: (file: string) => void }): ReactElement {
  const [find, setFind] = useState('')
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  const word = find.trim().toLowerCase()
  const fits = (f: TreeFile): boolean => word === '' || `${f.path} ${f.name} ${f.by?.tag ?? ''} ${f.by?.name ?? ''}`.toLowerCase().includes(word)
  const mine = yours.filter((f) => f.name.toLowerCase().includes(word))
  const parts = tree.made.some(isFolder)
  const made = filesOf(tree.made).filter(fits)
  const papers = tree.papers.filter(fits)

  // the folder of the open file is open from the start; a press turns it
  const isOpen = (f: Folder): boolean => word !== '' || f.files.some((x) => x.path === open) !== turned.has(f.id)
  const turn = (id: string): void =>
    setTurned((was) => {
      const now = new Set(was)
      if (!now.delete(id)) now.add(id)
      return now
    })
  const row = (f: TreeFile, sign?: IconName): ReactElement => (
    <Row key={f.path} name={f.name} title={f.path} sign={sign} on={f.path === open} onOpen={() => onOpen(f.path)}>
      {f.yours && <Tag>yours</Tag>}
      {f.by?.state === 'live' && <Mark state="live" size={14} />}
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
        <GroupHead n={made.length}>Made by the team</GroupHead>
        {tree.made.map((x) => (isFolder(x) ? folder(x) : fits(x) && row(x, parts ? undefined : signOf(x.path))))}
        {made.length === 0 && <p className="rf-none">{word ? 'No file fits.' : 'Nothing yet.'}</p>}
        {parts && folder({ id: PAPERS, name: 'Plan papers', files: tree.papers })}
        {!parts && papers.length > 0 && (
          <>
            <GroupHead n={papers.length}>Plan papers</GroupHead>
            {papers.map((f) => row(f, 'note'))}
          </>
        )}
        {mine.length > 0 && (
          <>
            <GroupHead n={mine.length}>From you</GroupHead>
            {mine.map((f) => (
              <Row key={f.id} name={f.name} sign={signOf(f.name)} on={open === YOURS + f.id} onOpen={() => onOpen(YOURS + f.id)}>
                {!f.enabled && 'not used'}
              </Row>
            ))}
          </>
        )}
        {word === '' && (tests || questions.length > 0 || tree.records.length > 0) && (
          <>
            <GroupHead>About the work</GroupHead>
            {tests && (
              <Row name="Tests" sign="check" on={open === TESTS} onOpen={() => onOpen(TESTS)}>
                {testsLine(tests)}
              </Row>
            )}
            {questions.length > 0 && (
              <Row name="Asked in the team" sign="msg" on={open === QUESTIONS} onOpen={() => onOpen(QUESTIONS)}>
                {questions.length}
              </Row>
            )}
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
