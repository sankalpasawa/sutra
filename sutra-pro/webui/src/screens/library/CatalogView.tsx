import type { ReactElement } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../components/ui/Icon'
import { Pill } from '../../components/ui/Pill'
import { Pagination } from '../../components/ui/Pagination'
import { TextBody } from '../../components/ui/FileBody'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import {
  artifactUrl,
  fetchArtifactImage,
  fetchArtifactText,
  fetchProgram,
  fileName,
  groupFiles,
  openArtifactFile,
  showArtifactInFolder,
  viewUrl,
  viewerFor,
} from '../../api/catalog'
import type { Artifact, ArtifactFile, FileKind, GroupedFiles, ProgramFacts } from '../../api/catalog'
import { useCatalog } from '../../hooks/useCatalog'
import { SharedLibraryBar, ShareBox } from './SharedLibrary'

type Shelf = 'summary' | 'agent' | 'human'
const SHELVES: ReadonlyArray<{ key: Shelf; label: string }> = [
  { key: 'summary', label: 'Summary' },
  { key: 'agent', label: 'Agent-readable' },
  { key: 'human', label: 'Human-readable' },
]

/** Finished artifacts shown to a page in the rail. */
export const CATALOG_PAGE = 12

/** Does a finished artifact match the search text? Label, business, type, run, date and status, case-insensitive. */
export function artifactMatches(a: Artifact, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [a.label, a.business, a.type, a.run, a.date, a.status].some((f) => (f ?? '').toLowerCase().includes(needle))
}

/** The Library catalog of a team's finished work (D475/D500/D501): the Shared library line, then the
 *  artifacts shelf — every whole artifact a saved run produced, searchable and 12 to a page — and, when one is opened, its three
 *  shelves (Summary / Agent-readable / Human-readable), a per-file viewer, the grouped Scripts view
 *  for a program, and Share for a program artifact. The search and the pager work on the list already read: no further request. */
export function CatalogView({ dept, query = '' }: { dept: string; query?: string }): ReactElement {
  const cat = useCatalog(dept || null)
  const [openId, setOpenId] = useState<string | null>(null)
  const artifacts = cat.status === 'ready' ? cat.catalog.artifacts : []
  const selected = useMemo(() => artifacts.find((a) => a.id === openId) ?? null, [artifacts, openId])
  const found = useMemo(() => artifacts.filter((a) => artifactMatches(a, query)), [artifacts, query])
  const list = usePagedList({ total: found.length, defaultSize: CATALOG_PAGE, mode: 'state', resetOn: [query.trim().toLowerCase(), dept] })
  const heading = useRef<HTMLHeadingElement>(null)

  // keep a selection valid as the list changes
  useEffect(() => {
    if (openId && !artifacts.some((a) => a.id === openId)) setOpenId(null)
  }, [artifacts, openId])

  return (
    <div className="cat">
      {dept && <SharedLibraryBar dept={dept} />}

      {!dept ? (
        <div className="cat-state" role="status">Pick a team to see its finished work.</div>
      ) : cat.status === 'loading' ? (
        <div className="cat-state" role="status">Loading the catalog…</div>
      ) : cat.status === 'missing' ? (
        <div className="cat-state" role="status">This team has no catalog yet.</div>
      ) : cat.status === 'error' ? (
        <div className="cat-state" role="alert">
          <p>The catalog could not load right now.</p>
          <button type="button" className="btn" onClick={cat.reload}>Try again</button>
        </div>
      ) : artifacts.length === 0 ? (
        <div className="cat-state">
          Nothing finished yet. Whole artifacts a run produces appear here.
        </div>
      ) : (
        <div className={`cat-body${selected ? ' has-pane' : ''}`}>
          <aside className="cat-rail" aria-label="Finished work">
            <h3 className="cat-rail-head bric" tabIndex={-1} ref={heading}>Finished work</h3>
            {found.length === 0 ? (
              <div className="cat-state">No finished work matches “{query.trim()}”.</div>
            ) : (
              <div className="cat-list">
                <ul>
                  {pageSlice(found, list).map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        className={`cat-card${a.id === openId ? ' sel' : ''}`}
                        aria-current={a.id === openId ? 'true' : undefined}
                        onClick={() => setOpenId(a.id)}
                      >
                        <span className="cat-card-top">
                          <span className="cat-card-title clamp-2">{a.label}</span>
                          {a.isProgram ? <Pill tone="blue">Program</Pill> : a.tag ? <Pill tone="neutral">{a.tag}</Pill> : null}
                        </span>
                        {a.business && <span className="cat-card-biz trunc">{a.business}</span>}
                        <span className="cat-card-meta trunc">
                          {[a.date, a.status].filter(Boolean).join(' · ') || a.run}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Pagination list={list} label="Finished work" headingRef={heading} />
          </aside>
          <section className="cat-pane" aria-label="Artifact">
            {selected ? (
              <ArtifactDetail dept={dept} artifact={selected} onClose={() => setOpenId(null)} />
            ) : (
              <div className="cat-pane-idle">
                <h3 className="bric">Pick an artifact</h3>
                <p>Open one to read its summary, its data and its files. A program shows its scripts, its tests and how its last real run ended.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

function ArtifactDetail({ dept, artifact, onClose }: { dept: string; artifact: Artifact; onClose: () => void }): ReactElement {
  const [shelf, setShelf] = useState<Shelf>('summary')
  const [sharing, setSharing] = useState(false)

  return (
    <div className="ad" key={artifact.id}>
      <div className="ad-head">
        <div>
          <h3 className="bric">{artifact.label}</h3>
          <div className="ad-sub">
            {[artifact.business, artifact.businessType, artifact.date].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="ad-head-acts">
          {artifact.status && <Pill tone={/done/i.test(artifact.status) ? 'done' : 'neutral'}>{artifact.status}</Pill>}
          {artifact.isProgram && (
            <button type="button" className="btn" onClick={() => setSharing((v) => !v)} aria-expanded={sharing}>
              {sharing ? 'Hide share' : 'Share to shared library'}
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onClose} aria-label="Close">
            <Icon name="close" size={15} />
          </button>
        </div>
      </div>

      {sharing && artifact.isProgram && (
        <ShareBox dept={dept} refItem={{ kind: 'program', run: artifact.run, type: artifact.type }} onClose={() => setSharing(false)} />
      )}

      <div className="ad-shelves" role="tablist" aria-label="Shelves">
        {SHELVES.map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={shelf === s.key}
            className={shelf === s.key ? 'on' : ''}
            onClick={() => setShelf(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="ad-shelf-body">
        {shelf === 'summary' && <SummaryShelf artifact={artifact} />}
        {shelf === 'agent' && <AgentShelf dept={dept} artifact={artifact} />}
        {shelf === 'human' && <HumanShelf dept={dept} artifact={artifact} />}
      </div>
    </div>
  )
}

function SummaryShelf({ artifact }: { artifact: Artifact }): ReactElement {
  return (
    <div className="ad-summary">
      <dl>
        <div><dt>Run</dt><dd className="mono">{artifact.run}</dd></div>
        <div><dt>Type</dt><dd className="mono">{artifact.type}</dd></div>
        {artifact.businessType && <div><dt>Kind</dt><dd>{artifact.businessType}</dd></div>}
        {artifact.date && <div><dt>Date</dt><dd>{artifact.date}</dd></div>}
      </dl>
      {artifact.checks.length > 0 && (
        <>
          <h4 className="bric">Checks</h4>
          <ul className="ad-checks">
            {artifact.checks.map((c) => (
              <li key={c.label}>
                <span className="ad-check-k">{c.label}</span>
                <span className="ad-check-v">{c.value}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/** Agent-readable: the artifact's data file (JSON), the shape the agents read. */
function AgentShelf({ dept, artifact }: { dept: string; artifact: Artifact }): ReactElement {
  if (!artifact.dataFile) {
    return <p className="ad-note">This artifact has no agent-readable data file.</p>
  }
  return <FileViewer dept={dept} run={artifact.run} folder="" path={artifact.dataFile} />
}

/** Human-readable: the files. A program is drawn in groups; anything else is a flat list. Each file
 *  opens in the viewer. */
function HumanShelf({ dept, artifact }: { dept: string; artifact: Artifact }): ReactElement {
  const [open, setOpen] = useState<string | null>(null)
  const program = useProgram(dept, artifact)

  if (artifact.files.length === 0 && artifact.file) {
    // a single-file artifact
    return <FileViewer dept={dept} run={artifact.run} folder="" path={artifact.file} onBack={undefined} />
  }
  if (artifact.files.length === 0) {
    return <p className="ad-note">No files to show.</p>
  }

  if (open) {
    return (
      <FileViewer
        dept={dept}
        run={artifact.run}
        folder={artifact.folder}
        path={open}
        onBack={() => setOpen(null)}
      />
    )
  }

  if (artifact.isProgram) {
    return <ProgramFiles files={artifact.files} program={program} onOpen={setOpen} />
  }
  return (
    <ul className="ad-files">
      {artifact.files.map((f) => (
        <li key={f.path}>
          <button type="button" className="linkbtn mono" onClick={() => setOpen(f.path)}>{f.path}</button>
        </li>
      ))}
    </ul>
  )
}

function ProgramFiles({
  files,
  program,
  onOpen,
}: {
  files: ArtifactFile[]
  program: ProgramFacts | null
  onOpen: (path: string) => void
}): ReactElement {
  const g: GroupedFiles = groupFiles(files, program)
  const command = program?.command ?? ''
  const run = program?.realRun ?? null

  const bytes = (b: number | null): string => (b != null ? `${b} bytes` : '')
  const block = (key: keyof GroupedFiles, title: string, note?: ReactElement): ReactElement | null => {
    const list = g[key]
    if (list.length === 0 && !note) return null
    return (
      <div className="pf-block">
        <h5>
          {title} ({list.length})
        </h5>
        {list.length > 0 && (
          <ul className="pf-list">
            {list.map((f) => {
              const isScript = key === 'scripts'
              const role = isScript ? (f as GroupedFiles['scripts'][number]).role : null
              const test = isScript ? (f as GroupedFiles['scripts'][number]).test : undefined
              return (
                <li key={f.path}>
                  <span>
                    <button type="button" className="linkbtn mono" onClick={() => onOpen(f.path)}>{f.path}</button>
                    {role && role !== 'code' && <span className="pf-role">{role === 'entry' ? 'entry script' : 'test script'}</span>}
                  </span>
                  <span className="sl-dim">
                    {role === 'entry' && command ? `runs with ${command}` : test ? `${test.pass ? 'passed' : 'failed'}${test.evidence ? ` · ${test.evidence}` : ''}` : bytes(f.bytes)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        {note}
      </div>
    )
  }

  const runNote =
    run != null ? (
      <p className="sl-dim">Last real run: {run.status}{run.time ? ` · ${run.time}` : ''}.</p>
    ) : program ? (
      <p className="sl-dim">This program has not been run for real yet.</p>
    ) : undefined

  return (
    <div className="pf">
      {block('scripts', 'Scripts', runNote)}
      {block('documents', 'Documents')}
      {block('data', 'Data and settings')}
      {block('other', 'Other files')}
    </div>
  )
}

/** What a program recorded (names only), fetched when its Human shelf opens (GET /api/artifact/program). */
function useProgram(dept: string, artifact: Artifact): ProgramFacts | null {
  const [facts, setFacts] = useState<ProgramFacts | null>(null)
  useEffect(() => {
    if (!artifact.isProgram) {
      setFacts(null)
      return
    }
    let alive = true
    fetchProgram(dept, artifact.run, artifact.type)
      .then((p) => {
        if (alive) setFacts(p)
      })
      .catch(() => {
        if (alive) setFacts(null)
      })
    return () => {
      alive = false
    }
  }, [dept, artifact.isProgram, artifact.run, artifact.type])
  return facts
}

/** A picture of an artifact, as an <img> of its own bytes (never a frame): read once, shown from an object URL that is let go of when
 *  the file closes. An SVG shown this way runs no script. */
function ImagePane({ dept, run, name, path }: { dept: string; run: string; name: string; path: string }): ReactElement {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    let made = ''
    setSrc(null)
    setFailed(false)
    fetchArtifactImage(dept, name, run)
      .then((b) => {
        if (!alive) return
        made = URL.createObjectURL(b)
        setSrc(made)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [dept, name, run])
  if (failed) return <p className="ad-note" role="alert">This file can’t be shown here (it may be over 2 MB).</p>
  if (!src) return <p className="ad-note" role="status">Opening…</p>
  return <img className="fv-img" src={src} alt={path} />
}

/** One file of an artifact, in the viewer for its kind: a BUILT page or site in a sandboxed (`sandbox=""`) /view frame (the only thing
 *  a frame is for), a picture as an image, and everything else (Markdown, text, code, a paged CSV/TSV table, JSON) from /api/artifact
 *  through the app's one document viewer (components/ui/FileBody.tsx); a download link and Open file / Show in folder (D500). The file is
 *  named by the run's own list, never built from the client. */
function FileViewer({
  dept,
  run,
  folder,
  path,
  onBack,
}: {
  dept: string
  run: string
  folder: string
  path: string
  onBack?: () => void
}): ReactElement {
  const name = folder ? fileName(folder, path) : path
  const kind: FileKind = viewerFor(path)
  const reads = kind !== 'frame' && kind !== 'image' && kind !== 'download'
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (!reads) return
    let alive = true
    setText(null)
    setFailed(false)
    fetchArtifactText(dept, name, run)
      .then((t) => {
        if (alive) setText(t)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [dept, name, run, reads])

  const act = (fn: typeof openArtifactFile): void => {
    setMsg('')
    void fn(dept, name, run).then((r) => setMsg(r.ok ? '' : r.error))
  }

  if (!name) {
    return <p className="ad-note" role="alert">This file cannot be opened from here.</p>
  }

  return (
    <div className="fv">
      <div className="fv-head">
        {onBack && (
          <button type="button" className="linkbtn fv-back" onClick={onBack}>All files</button>
        )}
        <b className="mono fv-path">{path}</b>
        <a className="btn ghost" href={artifactUrl(dept, name, run)} download={path.split('/').pop()}>Download</a>
        <button type="button" className="btn ghost" onClick={() => act(openArtifactFile)}>Open file</button>
        <button type="button" className="btn ghost" onClick={() => act(showArtifactInFolder)}>Show in folder</button>
      </div>
      {msg && <p className="fv-msg" role="status">{msg}</p>}
      {kind === 'frame' ? (
        <iframe className="fv-frame" sandbox="" title={path} src={viewUrl(dept, name, run)} />
      ) : kind === 'image' ? (
        <ImagePane dept={dept} run={run} name={name} path={path} />
      ) : kind === 'download' ? (
        <p className="ad-note">No preview for this kind of file. Use Download.</p>
      ) : text === null && !failed ? (
        <p className="ad-note" role="status">Opening…</p>
      ) : failed ? (
        <p className="ad-note" role="alert">This file can’t be shown here (it may be over 2 MB).</p>
      ) : (
        <TextBody kind={kind} text={text ?? ''} file={path} />
      )}
    </div>
  )
}
