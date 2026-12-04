import type { ReactElement } from 'react'
import type { ProjectFile } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { DocFrame } from './DocFrame'
import { fileView } from './projectFiles'
import type { ProjectContextState } from '../../hooks/useProjectContext'

/** One project file, opened from the Files tab's tree and shown in the sandboxed
 *  frame (the same `DocFrame` the Result tab uses for the brief — `sandbox=""`, so
 *  the file's own markup runs nothing and cannot reach the app).
 *
 *  Its text is the real one: `state` is what `useProjectContext` read from
 *  GET /api/teams/{dept}/files and GET /api/teams/{dept}/context
 *  (sutra_app/orchestrator/api/project_context.py:123 and :202). When the backend
 *  carries no text for the file, the frame is not drawn and the reason is said in
 *  plain words — never a blank page, never an invented file. */
export function FileView({
  file,
  state,
  onClose,
  reload,
}: {
  file: ProjectFile
  state: ProjectContextState
  onClose: () => void
  reload: () => void
}): ReactElement {
  const ctx = state.status === 'ready' ? state.data : null
  const view = fileView(file.name, ctx?.files.files.find((f) => f.id === file.id), ctx?.context)

  return (
    <div className="doc-view">
      <div className="dv-bar">
        <span className="dv-file">
          <Icon name="file" size={14} />
          {file.name}
        </span>
        <span className="dv-meta">{file.meta}</span>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="dv-body dv-body-file">
        {state.status === 'loading' && (
          <p className="pw-note" role="status">
            Reading {file.name}…
          </p>
        )}
        {state.status === 'error' && (
          <>
            <p className="pw-err" role="alert">
              {state.message}
            </p>
            <button type="button" className="btn ghost" onClick={reload}>
              Try again
            </button>
          </>
        )}
        {state.status === 'ready' && (
          <>
            {view.note && (
              <p className="pw-note" role="status">
                {view.note}
              </p>
            )}
            {view.have !== 'none' && (
              <DocFrame kind={view.kind} content={view.text} title={file.name} className="pw-frame dv-frame" />
            )}
          </>
        )}
      </div>
    </div>
  )
}
