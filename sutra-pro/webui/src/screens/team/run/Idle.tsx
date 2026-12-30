import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { ACCESS_SAYS } from '../../../api/newProject'
import { fetchProjectFolders } from '../../../api/projectFolders'
import { fetchFolderPath } from '../../../api/teamExports'
import { Icon } from '../../../components/ui/Icon'
import { TeamEmpty } from '../TeamEmpty'
import { useRun } from '../RunContext'

/** A project where nothing runs yet: its request box, and the folder that the team will work in, with what it may do there when it is a folder of yours. */
export function Idle(): ReactElement {
  const { deptId, name, archived, reload } = useRun()
  const [folder, setFolder] = useState('')
  const [may, setMay] = useState('')
  useEffect(() => {
    let alive = true
    // the box works without either
    fetchFolderPath(deptId).then((path) => alive && setFolder(path), () => undefined)
    fetchProjectFolders().then((all) => {
      const own = all.find((f) => f.id === deptId)
      if (alive && own) setMay(`${ACCESS_SAYS[own.access]}.`)
    }, () => undefined)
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
          <span className="k-row">
            <span className="k-ell">{folder}</span>
            {may && <span className="run-may">{`. ${may}`}</span>}
          </span>
        </p>
      )}
    </div>
  )
}
