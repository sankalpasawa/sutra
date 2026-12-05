/** DriftNotes — the "Chart notes" panel under the change log (ports chart_notes.js). GET /api/chart/notes
 *  gives notes about teams that look alike, a team with no purpose, a team nobody uses. Each node name
 *  inside a note's sentence is a button that opens that node's card; a note that can be acted on carries a
 *  'Say to Sutra' line the owner can hand to the chat agent. The notes change nothing by themselves. */
import type { ReactElement, ReactNode } from 'react'
import type { ChartNoteOut, ChartNotesOut, NoteNodeOut } from '../../api/graph'

const ID = /^[A-Za-z][A-Za-z0-9_.:-]{0,119}$/
const MAX_NOTES = 20
const INFO = 'These notes change nothing. To act on one, say it to Sutra in the chat.'

/** Split a note's `words` on the node labels (in order), so each label becomes a button. Pure + exported
 *  so it can be unit-tested. A label not found in the words stays plain text. */
export function noteSegments(note: ChartNoteOut): Array<string | NoteNodeOut> {
  const words = (note.words ?? '').replace(/\s+/g, ' ').trim()
  const nodes = (Array.isArray(note.nodes) ? note.nodes : []).filter((n) => n && typeof n === 'object')
  const out: Array<string | NoteNodeOut> = []
  let at = 0
  nodes.forEach((node) => {
    const label = (node.label ?? '').trim()
    const id = (node.id ?? '').trim()
    const found = label === '' ? -1 : words.indexOf(label, at)
    if (found < 0 || !ID.test(id)) return
    if (found > at) out.push(words.slice(at, found))
    out.push({ id, label })
    at = found + label.length
  })
  if (at < words.length) out.push(words.slice(at))
  return out
}

export function DriftNotes({ out, onNodeClick, onSay }: { out: ChartNotesOut; onNodeClick: (id: string) => void; onSay?: (text: string) => void }): ReactElement | null {
  const notes = (Array.isArray(out?.notes) ? out.notes : []).filter((n) => n && (n.words ?? '').trim() !== '').slice(0, MAX_NOTES)
  const total = typeof out?.total === 'number' && out.total >= notes.length ? Math.floor(out.total) : notes.length
  const more = total - notes.length
  return (
    <section className="ocnotes" aria-label="Chart notes">
      <h4 className="oclog-head">Chart notes</h4>
      {notes.length === 0 ? (
        <p className="oc-none">Nothing flagged.</p>
      ) : (
        <>
          <ul className="ocnotelist">
            {notes.map((note, i) => {
              const say = (note.say ?? '').trim()
              const segs = noteSegments(note)
              return (
                <li key={i} className={`ocnote k-${note.kind ?? 'other'}`}>
                  <span className="ocsent">
                    {segs.map((s, j): ReactNode =>
                      typeof s === 'string' ? (
                        <span key={j}>{s}</span>
                      ) : (
                        <button key={j} type="button" className="linkbtn ocnodebtn" onClick={() => onNodeClick(s.id as string)}>
                          {s.label}
                        </button>
                      ),
                    )}
                  </span>
                  {say !== '' && (
                    <span className="ocsay">
                      Say:{' '}
                      {onSay ? (
                        <button type="button" className="linkbtn" onClick={() => onSay(say)}>
                          “{say}”
                        </button>
                      ) : (
                        <q>{say}</q>
                      )}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {more > 0 && <p className="oc-more">{more === 1 ? '1 more note is not shown.' : `${more} more notes are not shown.`}</p>}
          <p className="oc-info">{INFO}</p>
        </>
      )}
    </section>
  )
}
