import type { ReactElement } from 'react'
import { BudgetChip } from '../../components/ui/BudgetChip'
import { toSections, sectionOfTeam } from '../../api/sections'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import { OptionsPick } from '../start/OptionsPick'
import { RequestBox } from '../start/RequestBox'
import { MAX_REQUEST_FILES } from '../../api/newProject'
import { useKept } from '../../lib/keptRequest'
import { sendRequest } from '../../lib/sendRequest'
import { useRequest } from '../start/useRequest'
import { useRunOptions } from '../start/useRunOptions'
import '../../styles/start-page.css'

const NONE: File[] = []

/** A project where nothing runs: its one box, with the request in it that did not reach the team yet (screens/new/Held). A deleted project cannot be
 *  written to. `onSent` runs after the server took the request. */
export function TeamEmpty({ dept, name, archived, onSent }: { dept: string; name: string; archived: boolean; onSent: () => void }): ReactElement {
  const { text, setText, usd, setUsd, files, busy, error, send, gate } = useRequest(dept, MAX_REQUEST_FILES)
  // a request that did not reach the team: the files that it lost, and those that are in the project
  const [late] = useKept<File[] | null>(dept, 'late', null)
  const [there] = useKept(dept, 'there', NONE)
  const options = useRunOptions(dept)
  const { doc } = useSectionsStore()

  async function go(): Promise<void> {
    if (await send(() => sendRequest({ id: dept, name }, text.trim(), files.good, usd))) onSent()
  }

  if (archived)
    return (
      <div className="st-in">
        <h1 className="st-h1">This project was deleted. It cannot be changed.</h1>
      </div>
    )
  const missing = files.list.filter((f) => late?.includes(f.file)).length
  return (
    <div className="st-in">
      <h1 className="st-h1">{late ? 'Your request is still here.' : `What should ${name} do first?`}</h1>
      {missing > 0 && (
        <p className="k-t14 k-m">{missing === 1 ? 'One file' : `${missing} files`} could not be read. Send the request to try {missing === 1 ? 'it' : 'them'} again, or take {missing === 1 ? 'it' : 'them'} out first.</p>
      )}
      <RequestBox text={text} onText={setText} files={files} there={there} late={late ?? NONE} focus busy={busy} held={options.busy} error={error} onSend={() => void go()}>
        <BudgetChip scope={dept} text={text} usd={usd} onChange={setUsd} />
        <OptionsPick options={options} sections={toSections(doc)} section={sectionOfTeam(doc, dept)} onSection={(id) => void sectionsStore.move(dept, id)} />
      </RequestBox>
      {gate}
    </div>
  )
}
