import { useState } from 'react'
import type { ReactElement } from 'react'
import { BudgetChip } from '../../components/ui/BudgetChip'
import { Icon } from '../../components/ui/Icon'
import { toSections, sectionOfTeam } from '../../api/sections'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import { OptionsPick } from '../start/OptionsPick'
import { RequestBox } from '../start/RequestBox'
import { dropRequest, keptRequest } from '../start/keptRequest'
import { sendRequest } from '../start/sendRequest'
import { useGate } from '../start/useGate'
import { useRequestFiles } from '../start/useRequestFiles'
import { useRunOptions } from '../start/useRunOptions'
import '../../styles/start-page.css'

/** A project where nothing runs: its one box, with the request in it that did not reach the team yet (screens/new/Held). A deleted project cannot be
 *  written to. `onSent` runs after the server took the request. */
export function TeamEmpty({ dept, name, archived, onSent }: { dept: string; name: string; archived: boolean; onSent: () => void }): ReactElement {
  const [kept] = useState(() => keptRequest(dept))
  const [text, setText] = useState(kept?.text ?? '')
  const [usd, setUsd] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const files = useRequestFiles(kept?.files)
  const options = useRunOptions(dept)
  const { doc } = useSectionsStore()
  const { pass, gate } = useGate()

  async function send(): Promise<void> {
    if (options.busy) return
    setBusy(true)
    setError('')
    try {
      if (!(await pass())) return
      await sendRequest({ id: dept, name }, text.trim(), files.good, usd)
      dropRequest(dept)
      onSent()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (archived)
    return (
      <div className="st-in">
        <h1 className="st-h1">This project was deleted. It cannot be changed.</h1>
      </div>
    )
  const missing = kept?.files.length ?? 0
  return (
    <div className="st-in">
      <h1 className="st-h1">{kept?.text ? 'Your request is still here.' : `What should ${name} do first?`}</h1>
      {kept?.text && missing > 0 && (
        <p className="k-t14 k-m">{missing === 1 ? 'One file' : `${missing} files`} could not be read. Send the request to try {missing === 1 ? 'it' : 'them'} again, or take {missing === 1 ? 'it' : 'them'} out first.</p>
      )}
      <RequestBox text={text} onText={setText} files={files} focus busy={busy} error={error} onSend={() => void send()}>
        <BudgetChip scope={dept} usd={usd} onChange={setUsd} />
        <OptionsPick options={options} sections={toSections(doc)} section={sectionOfTeam(doc, dept)} onSection={(id) => void sectionsStore.move(dept, id)} />
      </RequestBox>
      {kept?.folder && (
        <p className="k-t14 k-m k-row st-folder">
          <Icon name="folder" size={16} />
          {kept.folder}
        </p>
      )}
      {gate}
    </div>
  )
}
