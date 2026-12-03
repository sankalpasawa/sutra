import { Fragment } from 'react'
import type { ReactElement } from 'react'
import type { FileGroup, ProjectDetail, ProjectDoc, ProjectFile } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { Pill } from '../../components/ui/Pill'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'

const GROUP_LABEL: Record<FileGroup, string> = { documents: 'Documents', code: 'Code', results: 'Results' }
const GROUPS: FileGroup[] = ['documents', 'code', 'results']

function AgentStrip({ detail }: { detail: ProjectDetail }): ReactElement {
  return (
    <div className="agent-strip">
      {detail.agents.map((a, i) => (
        <Fragment key={a.key}>
          {i > 0 && (
            <span className="agent-arrow chev-right" aria-hidden="true">
              <Icon name="chevron" size={13} />
            </span>
          )}
          <div className={`agent-card ${a.state}`}>
            <div className="ac-head">
              <Avatar initials={a.name.charAt(0)} color={AGENT_COLOR[a.key]} size={20} />
              <span className="ac-name">{a.name}</span>
              <Pill tone={a.state === 'done' ? 'done' : 'working'}>{a.state === 'done' ? 'Done' : 'Working'}</Pill>
            </div>
            <div className="ac-blurb">{a.blurb}</div>
          </div>
        </Fragment>
      ))}
    </div>
  )
}

function FileTree({ files, selectedId }: { files: ProjectFile[]; selectedId: string }): ReactElement {
  return (
    <div className="file-tree">
      {GROUPS.map((g) => {
        const items = files.filter((f) => f.group === g)
        if (items.length === 0) return null
        return (
          <div key={g} className="ft-group">
            <div className="ft-head">{GROUP_LABEL[g]}</div>
            {items.map((f) => (
              <button key={f.id} type="button" className={`ft-row${f.id === selectedId ? ' sel' : ''}`}>
                <Icon name="file" size={14} className="ft-ico" />
                <span className="ft-meta">
                  <span className="ft-name">{f.name}</span>
                  <span className="ft-sub">{f.meta}</span>
                </span>
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}

function DocViewer({ doc, fileName }: { doc: ProjectDoc; fileName: string }): ReactElement {
  return (
    <div className="doc-view">
      <div className="dv-bar">
        <span className="dv-file">
          <Icon name="file" size={14} />
          {fileName}
        </span>
        {doc.check && <Pill tone="passed">{doc.check}</Pill>}
        <span className="spacer" />
        <button type="button" className="btn ghost">
          Download
        </button>
      </div>
      <div className="dv-body">
        <article className="dv-doc">
          <h1 className="dv-title bric">{doc.title}</h1>
          <div className="dv-byline">{doc.byline}</div>
          {doc.sections.map((s, i) => (
            <section key={i}>
              <h2 className="dv-h2 bric">{s.heading}</h2>
              {s.body.map((p, j) => (
                <p key={j}>{p}</p>
              ))}
            </section>
          ))}
        </article>
      </div>
    </div>
  )
}

/** General — the agent project's work view (deck screen 00): the five agents,
 *  the file tree, and the open document. */
export function GeneralView({ detail }: { detail: ProjectDetail }): ReactElement {
  const docFile = detail.files.find((f) => f.id === detail.doc.id)
  return (
    <div className="general">
      <AgentStrip detail={detail} />
      <div className="general-work">
        <FileTree files={detail.files} selectedId={detail.doc.id} />
        <DocViewer doc={detail.doc} fileName={docFile?.name ?? `${detail.doc.id}.md`} />
      </div>
    </div>
  )
}
