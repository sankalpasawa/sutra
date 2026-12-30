import type { ReactElement } from 'react'
import { FOLDER_CHARS, desktopFolderPicker } from '../../api/newProject'
import type { Access } from '../../api/newProject'
import { fetchProjectFolders } from '../../api/projectFolders'
import { fetchWorkdir } from '../../api/workdir'
import { Button, LinkButton } from '../../components/ui/Button'
import { Field, Seg } from '../../components/ui/controls'
import { exampleFolder } from '../../lib/paths'
import { useRead } from '../team/side/useRead'

/** Which folder a recipe about "your folder" will read, before it starts: the project's own, or the working folder of all teams. When there is neither it says so,
 *  and a new project can be given one here. Nothing is said while that is read, or when it could not be. */
export function RecipeFolder({ project, folder, access, onFolder, onAccess }: { project: { id: string; name: string } | null; folder: string; access: Access; onFolder: (path: string) => void; onAccess: (access: Access) => void }): ReactElement | null {
  const { read } = useRead(() => Promise.all([fetchWorkdir(), fetchProjectFolders()]), 'folders')
  if (read.status !== 'ready') return null
  const [all, own] = read.data
  const shared = all.usable ? all.path : ''
  const picker = desktopFolderPicker()
  if (project) {
    const path = own.find((f) => f.id === project.id)?.path || shared
    return (
      <Field label="The folder it reads">
        {path ? (
          <p className="k-t14 k-wrap">{path}</p>
        ) : (
          <div className="k-row rc-file">
            <p className="k-t14 k-ask k-gr">{project.name} has no folder of yours, so the team finds nothing to read.</p>
            <LinkButton to="/settings?group=workdir">Choose one</LinkButton>
          </div>
        )}
      </Field>
    )
  }
  const choose = async (): Promise<void> => {
    const path = await picker?.().catch(() => null)
    if (path) onFolder(path)
  }
  return (
    <Field label="The folder it reads">
      <div className="k-row rc-file">
        <input className="k-in" aria-label="The full path of the folder" placeholder={shared || `The full path, like ${exampleFolder('Bookings')}`} value={folder} maxLength={FOLDER_CHARS} autoComplete="off" spellCheck={false} onChange={(e) => onFolder(e.target.value)} />
        {picker && (
          <Button icon="folder" onClick={() => void choose()}>
            Choose
          </Button>
        )}
      </div>
      {folder.trim() ? (
        <Seg
          small
          label="What the team may do there"
          value={access}
          options={[
            { value: 'edit', label: 'Read and change' },
            { value: 'read', label: 'Only read' },
          ]}
          onChange={onAccess}
        />
      ) : shared ? (
        <span className="k-t13 k-m">Your working folder, unless you choose another one.</span>
      ) : (
        <span className="k-t13 k-ask">No folder is chosen, so the team finds nothing to read. Choose one here.</span>
      )}
    </Field>
  )
}
