/** parseCard: the stored `card` read defensively. Whatever the store holds, it never throws and no string it returns can be
 *  "[object Object]" (every string field passes through plain()). */
import { parseCard, plain } from '../api/chatCards'
import { cards } from '../test/fixtures/chatWire'

/** Every string anywhere in a value (keys excluded). */
function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, out))
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => allStrings(x, out))
  return out
}

describe('parseCard', () => {
  it('reads each of the twelve card types the server sends', () => {
    for (const [type, raw] of Object.entries(cards)) {
      const card = parseCard(raw)
      expect(card, type).not.toBeNull()
      expect(card!.type, type).toBe(type)
    }
  })

  it('reads the fields the view needs, from the wire keys', () => {
    expect(parseCard(cards.needs_you)).toEqual({ type: 'needs_you', deptName: 'Web Design', text: 'Which brand colour should the page use?', options: ['Rust', 'Slate', 'Moss'] })
    expect(parseCard(cards.approval)).toEqual({ type: 'approval', question: 'Add a Support team?', impact: ['One new team'], adds: ['Support site'] })
    expect(parseCard(cards.choice)).toMatchObject({ options: ['Static site', 'Web app'] })
    expect(parseCard(cards.done)).toMatchObject({ deptId: 'web-design', status: 'done', outcome: 'The page is live.' })
    expect(parseCard(cards.chart_change)).toMatchObject({ added: 1, moved: 0, archived: 0, pending: true })
    expect(parseCard(cards.deliverable)).toMatchObject({ changes: { files: [{ path: 'index.html', status: 'new' }], more: 0 } })
  })

  it('hostile input never throws and never yields "[object Object]"', () => {
    const hostile: unknown[] = [
      { type: 'approval', question: {}, options: 'x', impact: { a: 1 }, adds: [null, 5, { name: {} }] },
      { type: 'choice', question: 5, options: [{ label: {} }, { id: [] }, null, 7] },
      { type: 'task', title: 5, dept_name: {}, dept_id: [], project_id: 9, status: {} },
      { type: 'done', outcome: { x: 1 }, report: 'nope', dept_name: [] },
      { type: 'needs_you', text: {}, options: { 0: 'a' } },
      { type: 'deliverable', label: {}, text: 4, changes: { files: 'x', more: 'y' } },
      { type: 'atom', label: {}, goal: [], rows: [{ label: {}, text: {} }, 3] },
      { type: 'chart_change', summary: {}, added: 'x', moved: { length: 3 } },
      { type: { nested: true } },
      { type: 'mystery', anything: {} },
    ]
    for (const raw of hostile) {
      let card: ReturnType<typeof parseCard> = null
      expect(() => {
        card = parseCard(raw)
      }, JSON.stringify(raw)).not.toThrow()
      for (const s of allStrings(card)) expect(s).not.toContain('[object Object]')
    }
    expect(parseCard({ type: 'approval', question: {}, impact: 'x' })).toMatchObject({ question: '', impact: [] })
    expect(parseCard({ type: 'choice', question: {}, options: 'x' })).toMatchObject({ question: '', options: [] })
    expect(parseCard({ type: 'task', title: 5 })).toMatchObject({ title: '' })
  })

  it('a card with no usable type is null', () => {
    for (const raw of [null, undefined, 'x', 5, [], {}, { type: '' }, { type: 5 }, { question: 'q' }]) expect(parseCard(raw)).toBeNull()
  })

  it('a type this build does not know is an "other" card that names it', () => {
    expect(parseCard({ type: 'mystery', x: 1 })).toEqual({ type: 'other', name: 'mystery' })
  })

  it('plain() is the string itself or the empty string, never a conversion', () => {
    expect(plain('a')).toBe('a')
    expect(plain({})).toBe('')
    expect(plain(5)).toBe('')
    expect(plain(null)).toBe('')
  })
})
