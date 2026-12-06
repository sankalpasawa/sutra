import type { ReactElement } from 'react'
import type { ProjectFile } from '../../api/types'
import { DocBar } from '../../components/ui/DocBar'
import { TextBody } from '../../components/ui/FileBody'
import { canRead, extOf, fileView } from './projectFiles'
import { when } from '../team/result'
import { useFileContent } from '../../hooks/useFileContent'
import type { ProjectContextState } from '../../hooks/useProjectContext'

/** One project file, opened from the Files tab's tree and shown by the app's one
 *  document viewer (`TextBody`, the same the team page and the Library catalog use):
 *  Markdown through markdown.tsx, a CSV as a paged table, anything else as text. The
 *  file's own markup is text on the page and runs nothing.
 *
 *  Its text is the server's own: GET /api/teams/{dept}/files/{fid}/content (D515,
 *  sutra_app/orchestrator/api/project_context.py:129). The row it came from decides
 *  whether to ask at all — an image or a PDF is kept for reference and has no text,
 *  so nothing is requested and the reason is said in plain words. A refusal shows the
 *  server's own sentence and a "Try again"; a file longer than the cap shows its
 *  opening and says so. Never a blank page, never an invented file. */
export function FileView({
  file,
  state,
  dept,
  onClose,
  reload,
}: {
  file: ProjectFile
  /** the project's file list, instructions and memory — the row's own facts come from it */
  state: ProjectContextState
  /** the resolved team id the content route takes; null while it is being resolved */
  dept: string | null
  onClose: () => void
  reload: () => void
}): ReactElement {
  const ctx = state.status === 'ready' ? state.data : null
  const row = ctx?.files.files.find((f) => f.id === file.id)
  const readable = state.status === 'ready' && canRead(row)
  const content = useFileContent(dept, { id: file.id, name: file.name }, readable)
  const data = content.state.status === 'ready' ? content.state.data : null
  const view = fileView(file.name, row, data)
  const reading = state.status === 'loading' || content.state.status === 'loading'
  const failed =
    state.status === 'error' ? state.message : content.state.status === 'error' ? content.state.message : ''
  const retry = content.state.status === 'error' ? content.reload : reload

  return (
    <div className="doc-view">
      <DocBar
        badge={(extOf(file.name) || 'file').toUpperCase().slice(0, 5)}
        name={file.name}
        provenance={row?.addedAt && when(row.addedAt) ? `Added ${when(row.addedAt)}` : undefined}
        actions={
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        }
        meta={file.meta}
      />
      <div className="dv-body dv-body-file">
        {reading && (
          <p className="pw-note" role="status">
            Reading {file.name}…
          </p>
        )}
        {!reading && failed && (
          <>
            <p className="pw-err" role="alert">
              {failed}
            </p>
            <button type="button" className="btn ghost" onClick={retry}>
              Try again
            </button>
          </>
        )}
        {!reading && !failed && (
          <>
            {view.note && (
              <p className="pw-note" role="status">
                {view.note}
              </p>
            )}
            {view.have !== 'none' && (
              <div className="dv-doc" role="document" aria-label={file.name}>
                <TextBody kind={view.kind} text={view.text} file={file.name} complete={view.have === 'whole'} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
