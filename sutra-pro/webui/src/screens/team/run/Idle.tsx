import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFolderPath } from '../../../api/teamExports'
import { Icon } from '../../../components/ui/Icon'
import { TeamEmpty } from '../TeamEmpty'
import { useRun } from '../RunContext'

/** A project where nothing runs yet: its request box, and the folder that the team will work in. */
export function Idle(): ReactElement {
  const { deptId, name, archived, reload } = useRun()
  const [folder, setFolder] = useState('')
  useEffect(() => {
    let alive = true
    fetchFolderPath(deptId)
      .then((path) => alive && setFolder(path))
      .catch(() => undefined) // the box works without the folder's name
    return () => {
      alive = false
    }
  }, [deptId])
  return (
    <div className="run-idle">
      <TeamEmpty dept={deptId} name={name} archived={archived} onSent={reload} />
      {folder && (
        <p className="k-row k-t14 k-m run-folder">
          <Icon name="folder" size={16} />
          <span className="k-ell">{folder}</span>
        </p>
      )}
    </div>
  )
}
