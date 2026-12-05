import { toProjectDetail } from '../hooks/useProjectDetail'
import type { ProjectSnapshot } from '../api/project'
import type { CtxFile, FileContent } from '../api/projectContext'
import { mapFileContent } from '../api/projectContext'
import { canRead, docKindOf, fileView, groupOf, metaOf, recordNote, toProjectFiles } from '../screens/project/projectFiles'

/* The pure half of the Files tab: the rows of GET /api/teams/{dept}/files, and what the viewer
 * shows of ONE file once GET /api/teams/{dept}/files/{fid}/content has answered (D515,
 * sutra_app/orchestrator/api/project_context.py:127). No network, no mock mode needed. */

const file = (over: Partial<CtxFile> = {}): CtxFile => ({
  id: 'pf_000000000001',
  name: 'brief.md',
  kind: 'text',
  size: 2048,
  chars: 1860,
  enabled: true,
  addedAt: '2026-11-02T10:00:00Z',
  referenceOnly: false,
  ...over,
})

const content = (over: Partial<FileContent> = {}): FileContent => ({
  id: 'pf_000000000001',
  name: 'brief.md',
  kind: 'text',
  size: 7,
  text: '# Brief',
  chars: 7,
  truncated: false,
  maxBytes: 1_000_000,
  ...over,
})

describe('the Files tab rows — GET /api/teams/{dept}/files, mapped', () => {
  it('keeps the server order and groups a code file apart from a document', () => {
    const rows = toProjectFiles([
      file({ id: 'pf_1', name: 'brief.md' }),
      file({ id: 'pf_2', name: 'digest.py' }),
      file({ id: 'pf_3', name: 'brand.pdf', kind: 'pdf', chars: 0, referenceOnly: true }),
    ])
    expect(rows.map((r) => r.id)).toEqual(['pf_1', 'pf_2', 'pf_3'])
    expect(rows.map((r) => r.group)).toEqual(['documents', 'code', 'documents'])
    expect(groupOf('app.tsx')).toBe('code')
    expect(groupOf('notes.txt')).toBe('documents')
  })

  it('writes the meta line from what the server said, including "switched off"', () => {
    expect(metaOf(file())).toBe('text · 2.0 KB · 1,860 characters')
    expect(metaOf(file({ enabled: false }))).toBe('text · 2.0 KB · 1,860 characters · switched off')
    expect(metaOf(file({ name: 'brand.pdf', kind: 'pdf', size: 51234, chars: 0, referenceOnly: true }))).toBe(
      'PDF · 50.0 KB · reference only',
    )
  })

  it('maps nothing when the project has no file — never a sample row', () => {
    expect(toProjectFiles([])).toEqual([])
  })

  it('toProjectDetail carries the mapped files onto the detail the Files tab reads', () => {
    const snapshot = {
      project: { id: 'prj_inbox000000', title: 'Pulse', status: 'running', caps: { plan: [{ dept: 'pulse' }] } },
      nodes: [],
      edges: [],
      caps: { plan: [{ dept: 'pulse' }] },
      spend: {},
      approvals: [],
      cards: [],
      system_cards: [],
      questions: [],
      request: 'Make a landing page.',
      last_message_seq: 0,
    } as unknown as ProjectSnapshot
    const rows = toProjectFiles([file()])
    expect(toProjectDetail(snapshot, [], rows).files).toEqual(rows)
    // and still nothing when no files were read
    expect(toProjectDetail(snapshot, []).files).toEqual([])
  })
})

describe('a file’s text — mapped from the content endpoint (D515)', () => {
  it('maps the wire shape the server sends, snake_case to the UI’s own', () => {
    expect(
      mapFileContent({
        id: 'pf_000000000001',
        name: 'brief.md',
        kind: 'text',
        size: 2048,
        text: '# Brief',
        chars: 7,
        truncated: false,
        max_bytes: 1_000_000,
      }),
    ).toEqual(content({ size: 2048 }))
  })

  it('takes a cut answer as cut, and never invents a character count', () => {
    const cut = mapFileContent({ id: 'pf_1', name: 'long.txt', kind: 'text', size: 9_000_000, text: 'AAA', chars: 3, truncated: true, max_bytes: 1_000_000 })
    expect([cut.truncated, cut.chars, cut.maxBytes]).toEqual([true, 3, 1_000_000])
  })
})

describe('what the viewer shows for one row', () => {
  it('shows the real text of a Markdown file as Markdown', () => {
    expect(fileView('brief.md', file(), content())).toEqual({ kind: 'markdown', text: '# Brief', have: 'whole', note: '' })
    expect(docKindOf('digest.py')).toBe('text')
  })

  it('draws a CSV as a table and JSON as JSON, and any page or script as text that is never run', () => {
    expect(docKindOf('rows.csv')).toBe('table')
    expect(docKindOf('rows.TSV')).toBe('table')
    expect(docKindOf('data.json')).toBe('json')
    expect(docKindOf('notes.mdx')).toBe('markdown')
    expect(docKindOf('page.html')).toBe('text')
    expect(docKindOf('site/index.htm')).toBe('text')
    expect(docKindOf('noext')).toBe('text')
  })

  it('shows a file the project does not SEND — being switched off no longer hides its text', () => {
    // before D515 the text came out of the context preview, so a switched-off file could not be
    // read at all; the content endpoint serves the owner's own viewer either way.
    expect(fileView('brief.md', file({ enabled: false }), content())).toEqual({
      kind: 'markdown',
      text: '# Brief',
      have: 'whole',
      note: '',
    })
  })

  it('says a long file was cut, with the numbers the server gave', () => {
    const view = fileView('long.txt', file({ name: 'long.txt' }), content({ name: 'long.txt', text: 'AAA', chars: 1_000_000, truncated: true }))
    expect(view.have).toBe('parts')
    expect(view.note).toMatch(/longer than 1 MB/)
    expect(view.note).toMatch(/first 1,000,000 characters/)
  })

  it('says why there is nothing to show, instead of a blank page', () => {
    const pdf = file({ name: 'brand.pdf', kind: 'pdf', referenceOnly: true })
    expect(fileView('brand.pdf', pdf, null).note).toMatch(/keeps a PDF for reference/)
    expect(fileView('logo.png', file({ name: 'logo.png', kind: 'image', referenceOnly: true }), null).note).toMatch(/keeps an image for reference/)
    expect(fileView('gone.md', undefined, null).note).toMatch(/not in the project any more/)
    for (const v of [fileView('brand.pdf', pdf, null), fileView('gone.md', undefined, null)]) {
      expect(v.have).toBe('none')
      expect(v.text).toBe('')
    }
  })

  it('with no content yet it shows nothing and says nothing — the caller owns loading and refusals', () => {
    expect(fileView('brief.md', file(), null)).toEqual({ kind: 'markdown', text: '', have: 'none', note: '' })
  })

  it('only asks the server for a row whose text it could serve', () => {
    expect(canRead(file())).toBe(true)
    expect(canRead(file({ enabled: false }))).toBe(true)
    expect(canRead(file({ name: 'brand.pdf', kind: 'pdf', referenceOnly: true }))).toBe(false)
    expect(canRead(undefined)).toBe(false)
    expect(recordNote(file())).toBe('')
  })
})
