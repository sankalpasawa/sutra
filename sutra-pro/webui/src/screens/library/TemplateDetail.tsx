import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { changeWords, fetchTemplateDetail } from '../../api/templateDetail'
import type { ChecksWord, TemplateDetail as Detail, TemplateUse } from '../../api/templateDetail'
import { ActionChip, tooFewWords, chosenWords, fitWords } from './ActionChip'
import type { LibraryOrigin } from '../../api/libraryItems'
import { libraryAddress, teamRoute } from '../../lib/routes'
import { addressOf, entryWords, libraryEntry, libraryParams } from './libraryParams'
import { ShareBox } from './SharedLibrary'
import type { ShareRef } from '../../api/sharedLibrary'
import type { LibraryEntry } from './libraryParams'

const ORIGIN_WORDS: Record<LibraryOrigin, string> = { base: 'Built-in', starter: 'Built-in example', agent: 'Made by an agent' }
const CHECKS_WORDS: Record<ChecksWord, string> = { passed: 'Passed its checks', failed: 'Failed its checks', 'not finished': 'Not finished', 'not recorded': 'Not recorded' }
const CHECKS_TONE: Record<ChecksWord, string> = { passed: 'pill-done', failed: 'pill-amber', 'not finished': 'pill-neutral', 'not recorded': 'pill-neutral' }

const n = (k: number, one: string, many = `${one}s`): string => `${k.toLocaleString()} ${k === 1 ? one : many}`

type Read = { status: 'loading' } | { status: 'ready'; detail: Detail } | { status: 'missing' } | { status: 'failed' }

/** What names this template for a share (D880): the three parts of its family (`library/<artifact>/<section>/<slug>`) and the version shown.
 *  Null for a template no run made (it ships with Sutra: there is nothing of this computer's to share) and for a family of another shape. */
export function shareRefOf(d: Detail): Extract<ShareRef, { kind: 'template' }> | null {
  const m = /^library\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(d.family)
  return d.origin === 'agent' && m ? { kind: 'template', artifact: m[1], section: m[2], slug: m[3], version: d.version } : null
}

/** The summary line: "5 fields · 3 rules · used 4 times in 2 runs · last used 2026-12-01", or "not used yet". */
export function summaryWords(d: Detail): string {
  const s = d.summary
  const used = s.uses > 0 ? `used ${n(s.uses, 'time')} in ${n(s.runs, 'run')}${s.lastUsed ? ` · last used ${s.lastUsed}` : ''}` : 'not used yet'
  return `${n(s.fields, 'field')} · ${n(s.rules, 'rule')} · ${used}`
}

function UseRow({ u }: { u: TemplateUse }): ReactElement {
  const run = u.team ? (
    <Link className="tpl-link tpl-run" to={teamRoute(u.team, { run: u.run, tab: 'how' })}>
      {u.run}
    </Link>
  ) : (
    <span className="tpl-mono tpl-run" title="This computer no longer lists the run">
      {u.run}
    </span>
  )
  return (
    <tr>
      <td className="nowrap">{u.date ? u.date.slice(0, 10) : 'not recorded'}</td>
      <td>
        {run}
        {(u.workflow || u.workflowName) && <div className="tpl-sub">{[u.workflow, u.workflowName].filter(Boolean).join(' · ')}</div>}
      </td>
      <td>
        <ActionChip action={u.action} />
        <div className="tpl-sub">{`v${u.version}${u.madeHere ? ' · the run that made it' : ''}`}</div>
      </td>
      <td className="tpl-reason">
        {u.reason ?? 'No reason recorded.'}
        {u.tooFewFacts && <div className="tpl-sub">{tooFewWords(u.tooFewFacts)}</div>}
        {u.chosenBy && <div className="tpl-sub">{chosenWords(u.chosenBy)}</div>}
        {u.pickRejected.map((x, i) => (
          <div key={`r${i}`} className="tpl-sub">{`Refused: ${x.why}`}</div>
        ))}
        {u.shapeFit.length > 0 && <div className="tpl-sub">{fitWords(u.shapeFit)}</div>}
      </td>
      <td>
        {u.outputs.length === 0 ? (
          <span className="tpl-sub">none recorded</span>
        ) : (
          <ul className="tpl-files">
            {u.outputs.map((o) => (
              <li key={o.name}>
                {o.exists && u.team ? (
                  <Link className="tpl-link tpl-mono" to={teamRoute(u.team, { file: o.name, run: u.run, tab: 'files' })}>
                    {o.name}
                  </Link>
                ) : (
                  <span className="tpl-mono">
                    {o.name} <span className="tpl-sub">(no longer there)</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td>
        <span className={`pill ${CHECKS_TONE[u.checks]}`}>{CHECKS_WORDS[u.checks]}</span>
      </td>
    </tr>
  )
}

/** One template's page (D805): what it is, its fields and rules, every run that used it and why, its versions and who made it. Opened from a card, a
 *  run's "Template:" link, a step's Library row or the address `?tab=templates&entry=<name>@<version>[&family=]`; Back returns to where it was opened. */
export function TemplateDetail({ entry, family }: { entry: LibraryEntry; family: string | null }): ReactElement {
  const [params, setParams] = useSearchParams()
  const [sharing, setSharing] = useState(false)
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const asked = libraryEntry(entry.name, entry.version)

  useEffect(() => {
    let alive = true
    setRead({ status: 'loading' })
    fetchTemplateDetail(asked, family).then(
      (detail) => alive && setRead({ status: 'ready', detail }),
      (e: unknown) => alive && setRead({ status: e instanceof ApiError && e.status === 404 ? 'missing' : 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [asked, family, attempt])

  const grid = libraryAddress(libraryParams({ ...addressOf(params), entry: undefined, family: undefined }))
  const back = (
    <Link className="tpl-link" to={grid}>
      ← All templates
    </Link>
  )
  // another version of the same template: the address changes in place (Back still returns to the list, not through every version looked at)
  const toVersion = (d: Detail, v: number): void =>
    setParams(libraryParams({ ...addressOf(params), entry: libraryEntry(d.name, v), family: d.family || undefined }), { replace: true })

  if (read.status === 'loading') {
    return (
      <div className="tpl-page">
        {back}
        <div className="tpl-skel-list" role="status" aria-busy="true" aria-label="Loading the template">
          <div className="tpl-skel tpl-skel-head" />
          {[0, 1, 2, 3].map((i) => (
            <div className="tpl-skel" key={i} />
          ))}
        </div>
      </div>
    )
  }
  if (read.status === 'missing') {
    return (
      <div className="tpl-page">
        <div className="lib-state" role="status">
          <p>{`The library does not list “${entryWords(entry)}”. A template made by a test run, or with no recorded maker, is never listed.`}</p>
          <Link className="tpl-link" to={grid}>
            Back to the Library
          </Link>
        </div>
      </div>
    )
  }
  if (read.status === 'failed') {
    return (
      <div className="tpl-page">
        {back}
        <div className="lib-state" role="alert">
          <p>This template could not load right now.</p>
          <button type="button" className="btn" onClick={() => setAttempt((a) => a + 1)}>
            Retry
          </button>
        </div>
      </div>
    )
  }

  const d = read.detail
  const latest = d.versions.length ? Math.max(...d.versions.map((v) => v.version)) : d.latest
  // D880: a template a run of this computer made can be shared; the team that asks is the one whose run made it
  const shareRef = shareRefOf(d)
  const shareTeam = d.maker?.team ?? params.get('team') ?? ''
  return (
    <article className="tpl-page" aria-labelledby="tpl-name">
      {back}
      <header className="tpl-head">
        <div className="crow">
          <span className="pill pill-blue">{d.typeLabel}</span>
          <span className={`origin-badge origin-${d.origin}`}>{ORIGIN_WORDS[d.origin]}</span>
          {d.kind === 'generic' && <span className="pill pill-neutral">Generic</span>}
        </div>
        <h2 id="tpl-name" className="bric tpl-name">
          {d.name}
        </h2>
        <div className="tpl-headrow">
          <label className="tpl-ver">
            <span>Version</span>
            <select value={d.version} onChange={(e) => toVersion(d, Number(e.target.value))}>
              {d.versions.map((v) => (
                <option key={v.version} value={v.version}>
                  {`v${v.version}${v.version === latest ? ' (latest)' : ''}`}
                </option>
              ))}
            </select>
          </label>
          {d.version === latest ? <span className="pill pill-done">latest</span> : <span className="pill pill-amber">{`older version · latest is v${latest}`}</span>}
          {d.builtOn && (
            <span className="tpl-sub">
              Built on{' '}
              {d.builtOn.entry ? (
                <Link className="tpl-link" to={libraryAddress(libraryParams({ tab: 'templates', entry: d.builtOn.entry }))}>
                  {d.builtOn.name ?? d.builtOn.id}
                </Link>
              ) : (
                <code>{d.builtOn.id}</code>
              )}
            </span>
          )}
        </div>
        <p className="tpl-summary">{summaryWords(d)}</p>
        {d.description && <p className="tpl-desc">{d.description}</p>}
        {(d.useWhen || d.role) && (
          <p className="tpl-sub">{[d.useWhen ? `Use when: ${d.useWhen}` : null, d.role ? `Role: ${d.role}` : null].filter(Boolean).join(' · ')}</p>
        )}
        {d.maker ? (
          <p className="tpl-sub">
            {'Made by run '}
            {d.maker.team ? (
              <Link className="tpl-link" to={teamRoute(d.maker.team, { run: d.maker.run, tab: 'how' })}>
                {d.maker.run}
              </Link>
            ) : (
              <span className="tpl-mono">{d.maker.run}</span>
            )}
            {`${d.maker.workflow ? `, workflow ${d.maker.workflow}` : ''}${d.maker.date ? `, on ${d.maker.date.slice(0, 10)}` : ''}.`}
          </p>
        ) : (
          d.origin !== 'agent' && <p className="tpl-sub">Ships with Sutra; no run made it.</p>
        )}
        {shareRef && shareTeam && (
          <div className="tpl-share">
            <button type="button" className="btn ghost" aria-expanded={sharing} onClick={() => setSharing((v) => !v)}>
              {sharing ? 'Hide share' : 'Share to shared library'}
            </button>
            {sharing && <ShareBox key={`${d.family}@${d.version}`} dept={shareTeam} refItem={shareRef} onClose={() => setSharing(false)} />}
          </div>
        )}
      </header>

      <section aria-labelledby="tpl-fields-h">
        <h3 id="tpl-fields-h" className="tpl-kicker">
          Fields
        </h3>
        {d.fields.length === 0 ? (
          <p className="tpl-sub">This template names no fields.</p>
        ) : (
          <div className="tpl-table-wrap">
            <table className="tpl-table">
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Type</th>
                  <th scope="col">Required</th>
                  <th scope="col">Allowed values</th>
                  <th scope="col">What it holds</th>
                </tr>
              </thead>
              <tbody>
                {d.fields.map((f, i) => (
                  <tr key={`${f.section ?? ''}.${f.name}.${i}`}>
                    <td className="tpl-mono" style={{ paddingLeft: `${12 + f.depth * 20}px` }}>
                      {f.depth > 0 && (
                        <span aria-hidden="true" className="tpl-sub">
                          {'↳ '}
                        </span>
                      )}
                      {f.depth > 0 && <span className="sr-only">inside the field above: </span>}
                      {f.name}
                    </td>
                    <td className="tpl-mono">{f.type}</td>
                    <td>{f.required ? 'required' : 'optional'}</td>
                    <td>{f.allowed && f.allowed.length ? f.allowed.join(', ') : 'any'}</td>
                    <td>{f.description ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="tpl-rules-h">
        <h3 id="tpl-rules-h" className="tpl-kicker">
          Rules
        </h3>
        {d.rules.length === 0 ? (
          <p className="tpl-sub">No rule is checked on what this template makes.</p>
        ) : (
          <div className="tpl-table-wrap">
            <table className="tpl-table">
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Fields checked</th>
                  <th scope="col">From</th>
                </tr>
              </thead>
              <tbody>
                {d.rules.map((r, i) => (
                  <tr key={`${r.text}.${i}`}>
                    <td className="tpl-reason">{r.text}</td>
                    <td className="tpl-mono">{r.fields.length ? r.fields.join(', ') : 'the whole output'}</td>
                    <td className="nowrap">{r.from === 'generic' ? 'the generic template' : 'this template'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="tpl-uses-h">
        <h3 id="tpl-uses-h" className="tpl-kicker">
          How it’s used
        </h3>
        {d.uses.length === 0 ? (
          <p className="tpl-sub">Not used by any run yet.</p>
        ) : (
          <>
            <div className="tpl-table-wrap">
              <table className="tpl-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Run and workflow</th>
                    <th scope="col">What the run did</th>
                    <th scope="col">Why</th>
                    <th scope="col">Output files</th>
                    <th scope="col">Checks</th>
                  </tr>
                </thead>
                <tbody>
                  {d.uses.map((u, i) => (
                    <UseRow key={`${u.run}.${u.workflow ?? ''}.${i}`} u={u} />
                  ))}
                </tbody>
              </table>
            </div>
            {d.summary.uses === 0 && <p className="tpl-sub">Not used by any run yet: the row above is the run that made it.</p>}
            {d.usesTotal > d.uses.length && <p className="tpl-sub">{`The newest ${d.uses.length.toLocaleString()} of ${n(d.usesTotal, 'use')} are shown.`}</p>}
          </>
        )}
      </section>

      <section aria-labelledby="tpl-versions-h">
        <h3 id="tpl-versions-h" className="tpl-kicker">
          Versions
        </h3>
        <ul className="tpl-versions">
          {d.versions.map((v) => (
            <li key={v.version}>
              <button type="button" className="tpl-vrow" aria-current={v.version === d.version ? 'true' : undefined} onClick={() => toVersion(d, v.version)}>
                <b>{`v${v.version}`}</b>
                {v.version === latest && <span className="pill pill-done">latest</span>}
                <span>{changeWords(v.changes)}</span>
                <span className="tpl-sub">
                  {[v.madeBy ? `run ${v.madeBy.run}${v.madeBy.workflow ? `, ${v.madeBy.workflow}` : ''}` : '', v.created ? v.created.slice(0, 10) : ''].filter(Boolean).join(' · ')}
                </span>
                {v.version === d.version && <span className="tpl-sub">(shown)</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </article>
  )
}
