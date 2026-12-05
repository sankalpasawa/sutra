import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { GeneralView } from '../screens/project/GeneralView'
import type { ProjectDetail } from '../api/types'
import type { ProjectSnapshot } from '../api/project'

/* The panel's write controls, clicked for real. The API layer already pins each write's method, path
 * and body (project-context-live.test.ts); what these tests pin is that the RENDERED button calls the
 * right helper with the right arguments, and what the page does with the answer. fetch is stubbed:
 * every call is answered here and recorded, nothing reaches a server. Every test names, in the comment
 * above it, the one-line change that turns it red. */
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

interface Call {
  method: string
  url: string
  body: unknown
}
type Answer = (call: Call) => Response | undefined

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const empty = (status: number): Response => new Response(null, { status })

let calls: Call[] = []
let answer: Answer = () => undefined

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    return Promise.resolve(answer(call) ?? json(500, { error: { code: 'internal', message: 'unexpected call in the test' } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const DETAIL: ProjectDetail = {
  id: 'prj_abc123',
  name: 'Pulse Landing Page!',
  breadcrumb: 'Pulse',
  type: 'agent',
  status: 'Building',
  statusTone: 'building',
  partsDone: 0,
  partsTotal: 0,
  spent: 0,
  budget: 0,
  agents: [],
  files: [],
  doc: { id: 'request', title: 'Your request', version: '', byline: 'What you asked for.', sections: [] },
  work: [],
  chat: { who: 'Identity', blurb: '', messages: [], log: [] },
}

const SNAP: ProjectSnapshot = {
  project: { id: 'prj_abc123', title: 'Pulse', status: 'running', paused: false },
  nodes: [],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: 'pulse' }] },
  spend: {},
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: '',
  last_message_seq: 0,
}

const FILE = { id: 'pf_000000000001', name: 'brief.md', kind: 'text', size: 2048, chars: 1860, enabled: true, added_at: '2026-11-02T10:00:00Z', reference_only: false }
const FILES = {
  files: [FILE],
  totals: { files: 1, bytes: 2048, chars: 1860 },
  mode: 'whole',
  limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000 },
}
const INSTR = { text: 'Keep it plain.', rev: 'rev-one', updated_at: null, max_chars: 4000 }
const MEM = {
  enabled: true,
  entries: [
    { n: 2, text: 'Ship in British English.', source: 'owner', at: '2026-11-01T09:00:00Z', ref: '', on: true },
    { n: 1, text: 'Settled on the warm palette.', source: 'chat', at: '2026-10-30T15:00:00Z', ref: 's_1', on: true },
  ],
  rev: 'memrev01',
  max_entries: 30,
  entry_chars: 300,
}
const CTX = {
  off: false,
  mode: 'whole',
  sig: 's',
  chat_stable: 'Project: Pulse',
  chat_context: '',
  run_block: 'Run block',
  parts: [],
  files_used: ['brief.md'],
  files_total: 1,
  memory_on: true,
  sizes: { chat_stable: 14, chat_context: 0, run_block: 9 },
}

/** The four reads, each answerable differently; `writes` answers the write under test first. */
function serve(writes: Answer, over: { instr?: () => unknown; ctx?: unknown } = {}): Answer {
  return (c) => {
    const written = writes(c)
    if (written) return written
    if (c.url === '/api/projects/prj_abc123') return json(200, { caps: { plan: [{ ref: 'a1', dept: 'pulse' }] } })
    if (c.method === 'GET' && c.url === '/api/teams/pulse/files') return json(200, FILES)
    if (c.method === 'GET' && c.url === '/api/teams/pulse/instructions') return json(200, over.instr ? over.instr() : INSTR)
    if (c.method === 'GET' && c.url === '/api/teams/pulse/memory') return json(200, MEM)
    if (c.method === 'GET' && c.url.startsWith('/api/teams/pulse/context')) return json(200, over.ctx ?? CTX)
    return undefined
  }
}

async function openPanel(): Promise<void> {
  render(<GeneralView detail={DETAIL} snapshot={SNAP} />)
  fireEvent.click(await screen.findByRole('button', { name: /Project files & memory/ }))
  await screen.findByRole('dialog', { name: 'Project files and memory' })
  await screen.findByText('brief.md')
}

const writesOnly = (): Call[] => calls.filter((c) => c.method !== 'GET')
const reads = (url: string): number => calls.filter((c) => c.method === 'GET' && c.url === url).length

describe('the Files section', () => {
  // mutation: in onPick, send `name: 'file'` instead of f.name  (or drop fileToBase64's result) -> the body assertion fails
  it('Add files posts each chosen file as {name, content_b64} to the files route, then reads the files again', async () => {
    answer = serve((c) => (c.method === 'POST' && c.url === '/api/teams/pulse/files' ? json(201, { ...FILE, id: 'pf_000000000009', name: 'notes.txt' }) : undefined))
    await openPanel()
    const before = reads('/api/teams/pulse/files')

    const input = screen.getByLabelText('Choose files to add to the project')
    fireEvent.change(input, { target: { files: [new File(['hello'], 'notes.txt', { type: 'text/plain' })] } })

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'POST', url: '/api/teams/pulse/files', body: { name: 'notes.txt', content_b64: 'aGVsbG8=' } })
    await waitFor(() => expect(reads('/api/teams/pulse/files')).toBe(before + 1))
  })

  // mutation: in onPick, `break` after the first failure (or drop the failures list) -> the second file is not posted / the message is lost
  it('a file the server refuses is named with the server’s words, and the next file is still sent', async () => {
    answer = serve((c) => {
      if (c.method !== 'POST') return undefined
      return (c.body as { name: string }).name === 'a.bin'
        ? json(422, { error: { code: 'validation', message: 'That file is too large.' } })
        : json(201, { ...FILE, name: 'b.txt' })
    })
    await openPanel()

    fireEvent.change(screen.getByLabelText('Choose files to add to the project'), {
      target: { files: [new File(['x'], 'a.bin'), new File(['y'], 'b.txt')] },
    })

    expect(await screen.findByText('a.bin: That file is too large.')).toBeInTheDocument()
    expect(writesOnly().map((c) => (c.body as { name: string }).name)).toEqual(['a.bin', 'b.txt'])
  })

  // mutation: in the Save onClick, patch with `{ name: f.name }` instead of `{ name: draft.trim() }` -> the body assertion fails
  it('Rename patches the file’s own route with the trimmed new name only', async () => {
    answer = serve((c) => (c.method === 'PATCH' ? json(200, { ...FILE, name: 'plan.md' }) : undefined))
    await openPanel()

    fireEvent.click(screen.getByRole('button', { name: 'Rename brief.md' }))
    const field = screen.getByRole('textbox', { name: 'New name for brief.md' })
    expect(field).toHaveValue('brief.md')
    fireEvent.change(field, { target: { value: '  plan.md ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'PATCH', url: '/api/teams/pulse/files/pf_000000000001', body: { name: 'plan.md' } })
    // the rename box closes once it landed
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'New name for brief.md' })).toBeNull())
  })

  // mutation: make Cancel call patchFile (or remove its setRenamingId(null)) -> a write is recorded / the box stays open
  it('Cancel on a rename sends nothing', async () => {
    answer = serve(() => undefined)
    await openPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Rename brief.md' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'New name for brief.md' }), { target: { value: 'x.md' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('textbox', { name: 'New name for brief.md' })).toBeNull()
    expect(screen.getByText('brief.md')).toBeInTheDocument()
    expect(writesOnly()).toEqual([])
  })

  // mutation: in the Remove onClick, call removeAllFiles(dept) instead of removeFile(dept, f.id) -> the url assertion fails
  it('Remove deletes that one file’s route, then reads the files again', async () => {
    answer = serve((c) => (c.method === 'DELETE' ? empty(204) : undefined))
    await openPanel()
    const before = reads('/api/teams/pulse/files')

    fireEvent.click(screen.getByRole('button', { name: 'Remove brief.md from the project' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'DELETE', url: '/api/teams/pulse/files/pf_000000000001', body: undefined })
    await waitFor(() => expect(reads('/api/teams/pulse/files')).toBe(before + 1))
  })

  // mutation: make the first "Remove all files" click call removeAllFiles at once (skip the confirm) -> a DELETE is recorded before "Yes"
  it('Remove all files asks first, then deletes the collection route', async () => {
    answer = serve((c) => (c.method === 'DELETE' ? empty(204) : undefined))
    await openPanel()

    fireEvent.click(screen.getByRole('button', { name: 'Remove all files' }))
    expect(writesOnly()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }))
    expect(writesOnly()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Remove all files' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove all' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'DELETE', url: '/api/teams/pulse/files', body: undefined })
  })
})

describe('the Instructions section', () => {
  // mutation: in save, pass `instructions.rev` swapped for '' (or drop the rev argument) -> the body loses {rev: 'rev-one'}
  it('Save instructions puts {text, rev} to the instructions route, then reads it again', async () => {
    answer = serve((c) => (c.method === 'PUT' ? json(200, { ...INSTR, text: 'Be brief.', rev: 'rev-two' }) : undefined))
    await openPanel()
    const before = reads('/api/teams/pulse/instructions')

    fireEvent.change(screen.getByRole('textbox', { name: 'Project instructions' }), { target: { value: 'Be brief.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'PUT', url: '/api/teams/pulse/instructions', body: { text: 'Be brief.', rev: 'rev-one' } })
    await waitFor(() => expect(reads('/api/teams/pulse/instructions')).toBe(before + 1))
  })

  // mutation: in the catch, drop `isStale(e) ? STALE :` -> the server's own words show instead of the stale sentence and no Reload appears
  it('a 409 says the text changed, offers Reload, and Reload takes the server’s text over the draft', async () => {
    let served = INSTR
    answer = serve(
      (c) =>
        c.method === 'PUT'
          ? json(409, { error: { code: 'busy', message: 'busy', details: { stale: true } } })
          : undefined,
      { instr: () => served },
    )
    await openPanel()

    fireEvent.change(screen.getByRole('textbox', { name: 'Project instructions' }), { target: { value: 'My draft.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Changed since you opened it. Reload to see the new text. Reload')
    // nothing was overwritten: the owner's words are still in the field
    expect(screen.getByRole('textbox', { name: 'Project instructions' })).toHaveValue('My draft.')

    // meanwhile another window saved
    served = { ...INSTR, text: 'Saved elsewhere.', rev: 'rev-two' }
    const before = reads('/api/teams/pulse/instructions')
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }))

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Project instructions' })).toHaveValue('Saved elsewhere.'))
    expect(reads('/api/teams/pulse/instructions')).toBe(before + 1)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  // mutation: delete the `untouched ||` guard so the effect always setDraft(instructions.text) -> the draft is overwritten
  it('a read that brings different text does not overwrite what the owner is typing; Changed elsewhere offers it', async () => {
    let served = INSTR
    answer = serve((c) => (c.method === 'PUT' && c.url === '/api/teams/pulse/memory/settings' ? json(200, { ...MEM, enabled: false }) : undefined), {
      instr: () => served,
    })
    await openPanel()

    fireEvent.change(screen.getByRole('textbox', { name: 'Project instructions' }), { target: { value: 'Half-typed words' } })
    // any write of the panel re-reads all four sections; this one is the memory switch
    served = { ...INSTR, text: 'Saved elsewhere.', rev: 'rev-two' }
    fireEvent.click(screen.getByRole('switch', { name: 'Remember earlier work in this project' }))

    const note = await screen.findByRole('status', { name: '' })
    expect(note.textContent).toBe('Changed elsewhere — Reload')
    expect(screen.getByRole('textbox', { name: 'Project instructions' })).toHaveValue('Half-typed words')

    fireEvent.click(within(note).getByRole('button', { name: 'Reload' }))
    expect(screen.getByRole('textbox', { name: 'Project instructions' })).toHaveValue('Saved elsewhere.')
    expect(screen.queryByText('Changed elsewhere —', { exact: false })).toBeNull()
  })

  // mutation: in save, send `instructions.rev` instead of `loaded.current.rev` -> the kept draft is sent with the NEW rev and body.rev is 'rev-two'
  it('saving a kept draft sends the rev it was written against, so the newer text is refused, not overwritten', async () => {
    let served = INSTR
    answer = serve(
      (c) => {
        if (c.method === 'PUT' && c.url === '/api/teams/pulse/memory/settings') return json(200, { ...MEM, enabled: false })
        if (c.method === 'PUT' && c.url === '/api/teams/pulse/instructions') return json(409, { error: { code: 'busy', message: 'busy' } })
        return undefined
      },
      { instr: () => served },
    )
    await openPanel()
    fireEvent.change(screen.getByRole('textbox', { name: 'Project instructions' }), { target: { value: 'Half-typed words' } })
    served = { ...INSTR, text: 'Saved elsewhere.', rev: 'rev-two' }
    fireEvent.click(screen.getByRole('switch', { name: 'Remember earlier work in this project' }))
    await screen.findByText('Changed elsewhere —', { exact: false })

    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }))

    await waitFor(() => expect(writesOnly().filter((c) => c.url === '/api/teams/pulse/instructions')).toHaveLength(1))
    expect(writesOnly().find((c) => c.url === '/api/teams/pulse/instructions')).toEqual({
      method: 'PUT',
      url: '/api/teams/pulse/instructions',
      body: { text: 'Half-typed words', rev: 'rev-one' },
    })
    expect(await screen.findByText('Changed since you opened it. Reload to see the new text.', { exact: false })).toBeInTheDocument()
  })

  // mutation: make the effect skip `draftRef.current === instructions.text` -> after a save the saved text is flagged "Changed elsewhere"
  it('after a save lands, the field shows the saved text and no Changed elsewhere note', async () => {
    let served = INSTR
    answer = serve(
      (c) => {
        if (c.method !== 'PUT') return undefined
        served = { ...INSTR, text: 'Be brief.', rev: 'rev-two' }
        return json(200, served)
      },
      { instr: () => served },
    )
    await openPanel()

    fireEvent.change(screen.getByRole('textbox', { name: 'Project instructions' }), { target: { value: 'Be brief.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save instructions' }))

    await waitFor(() => expect(reads('/api/teams/pulse/instructions')).toBe(2))
    expect(screen.getByRole('textbox', { name: 'Project instructions' })).toHaveValue('Be brief.')
    expect(screen.queryByText('Changed elsewhere —', { exact: false })).toBeNull()
    expect(screen.getByRole('button', { name: 'Save instructions' })).toBeDisabled()
  })
})

describe('the Memory section', () => {
  // mutation: in the switch's onChange, send `{ enabled: true }` always (or `!e.target.checked`) -> the body assertion fails
  it('the memory switch puts {enabled} to the settings route', async () => {
    answer = serve((c) => (c.method === 'PUT' ? json(200, { ...MEM, enabled: false }) : undefined))
    await openPanel()

    fireEvent.click(screen.getByRole('switch', { name: 'Remember earlier work in this project' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'PUT', url: '/api/teams/pulse/memory/settings', body: { enabled: false } })
  })

  // mutation: in Add, post `newLine` untrimmed (drop .trim()) -> the body carries the spaces
  it('Add posts the trimmed line to the memory route and clears the box', async () => {
    answer = serve((c) => (c.method === 'POST' ? json(201, { n: 3, text: 'Use no jargon.', source: 'owner', at: 'x', ref: '', on: true }) : undefined))
    await openPanel()

    const box = screen.getByRole('textbox', { name: 'Add a line of your own' })
    fireEvent.change(box, { target: { value: '  Use no jargon. ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'POST', url: '/api/teams/pulse/memory', body: { text: 'Use no jargon.' } })
    await waitFor(() => expect(box).toHaveValue(''))
  })

  // mutation: in the edit Save, build the list from `memory.entries` unchanged (ignore editDraft) -> the text in the body is the old text
  it('editing a line puts the WHOLE list with only that line’s text changed, against the memory rev', async () => {
    answer = serve((c) => (c.method === 'PUT' ? json(200, MEM) : undefined))
    await openPanel()

    const row = screen.getByText('Ship in British English.').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    fireEvent.change(within(row).getByRole('textbox', { name: 'Edit this line' }), { target: { value: ' Ship in American English. ' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({
      method: 'PUT',
      url: '/api/teams/pulse/memory',
      body: {
        entries: [
          { n: 2, text: 'Ship in American English.', on: true },
          { n: 1, text: 'Settled on the warm palette.', on: true },
        ],
        rev: 'memrev01',
      },
    })
  })

  // mutation: in the line switch, set `on: true` always (or flip the wrong entry) -> the list in the body differs
  it('a line’s switch puts the whole list with only that line’s `on` flipped', async () => {
    answer = serve((c) => (c.method === 'PUT' ? json(200, MEM) : undefined))
    await openPanel()

    const row = screen.getByText('Settled on the warm palette.').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('switch', { name: 'Remember this line' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({
      method: 'PUT',
      url: '/api/teams/pulse/memory',
      body: {
        entries: [
          { n: 2, text: 'Ship in British English.', on: true },
          { n: 1, text: 'Settled on the warm palette.', on: false },
        ],
        rev: 'memrev01',
      },
    })
  })

  // mutation: in Delete, pass the array index instead of e.n -> the url ends /memory/0 instead of /memory/1
  it('Delete removes that line by its number', async () => {
    answer = serve((c) => (c.method === 'DELETE' ? json(200, MEM) : undefined))
    await openPanel()

    const row = screen.getByText('Settled on the warm palette.').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Delete this line' }))

    await waitFor(() => expect(writesOnly()).toHaveLength(1))
    expect(writesOnly()[0]).toEqual({ method: 'DELETE', url: '/api/teams/pulse/memory/1', body: undefined })
  })

  // mutation: drop `setStale(isStale(e))` in run -> a 409 shows no Reload button
  it('a stale memory write says so and offers Reload', async () => {
    answer = serve((c) => (c.method === 'PUT' ? json(409, { error: { code: 'busy', message: 'busy' } }) : undefined))
    await openPanel()
    const row = screen.getByText('Ship in British English.').closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('switch', { name: 'Remember this line' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Changed since you opened it. Reload to see the new text. Reload')
  })
})

describe('"What will be sent"', () => {
  const SENT = {
    ...CTX,
    chat_stable: 'Project: Pulse\nInstructions: Keep it plain.',
    chat_context: 'Excerpt: the warm palette',
    run_block: 'Project: Pulse\nMemory (2 lines)',
    sizes: { chat_stable: 1000, chat_context: 234, run_block: 31 },
  }

  // mutation: in SentSection, print `context.sizes.chatStable` alone -> the note says 1,000 instead of 1,234
  it('the chat number counts the stable block AND the excerpts shown under it; the run number is the run block’s', async () => {
    answer = serve(() => undefined, { ctx: SENT })
    await openPanel()

    const sent = screen.getByRole('heading', { name: 'What will be sent' }).closest('section') as HTMLElement
    expect(within(sent).getByText(/Exactly this goes to the model you choose/).textContent).toBe(
      'Exactly this goes to the model you choose when you ask in this project’s chat (1,234 characters) and, in a run, this (31 characters).',
    )
  })

  // mutation: in SentSection, drop the `\n\n${context.chatContext}` part of `chat` -> the excerpt is missing from the chat block
  it('the chat block is the stable text, a blank line, then the excerpts; the run block is its own text', async () => {
    answer = serve(() => undefined, { ctx: SENT })
    await openPanel()

    const sent = screen.getByRole('heading', { name: 'What will be sent' }).closest('section') as HTMLElement
    const blocks = Array.from(sent.querySelectorAll('details')).map((d) => [d.querySelector('summary')?.textContent, d.querySelector('pre')?.textContent])
    expect(blocks).toEqual([
      ['In a chat', 'Project: Pulse\nInstructions: Keep it plain.\n\nExcerpt: the warm palette'],
      ['In a run', 'Project: Pulse\nMemory (2 lines)'],
    ])
  })

  // mutation: change the chat fallback to the run's ('Nothing.') or swap the two blocks -> the exact fallback text differs
  it('an empty project says so in each block, in its own words', async () => {
    answer = serve(() => undefined, { ctx: { ...CTX, chat_stable: '', chat_context: '', run_block: '', sizes: { chat_stable: 0, chat_context: 0, run_block: 0 } } })
    await openPanel()

    const sent = screen.getByRole('heading', { name: 'What will be sent' }).closest('section') as HTMLElement
    expect(Array.from(sent.querySelectorAll('pre')).map((p) => p.textContent)).toEqual([
      'Nothing: the project has no file, no instructions and nothing remembered.',
      'Nothing.',
    ])
  })
})

describe('the brief’s Markdown download', () => {
  const BRIEF: ProjectDetail = {
    ...DETAIL,
    files: [{ id: 'request', name: 'request.md', group: 'documents', meta: '1 KB' }],
    doc: {
      id: 'request',
      title: 'Your brief',
      version: '',
      byline: 'Written for Pulse.',
      sections: [
        { heading: 'Goal', body: ['One screen.', 'The warm palette.'] },
        { heading: 'Tone', body: ['Plain and direct.'] },
      ],
    },
  }

  // mutation: change the heading marker '## ' to '# ', or drop the slug's `.replace(/^-+|-+$/g, '')`, in downloadDoc -> the Blob text / the filename differs
  it('saves "# title / byline / ## heading / body" as <project-slug>.md, as text/markdown', async () => {
    answer = serve(() => undefined)
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    const made: Blob[] = []
    URL.createObjectURL = vi.fn((b: Blob) => {
      made.push(b)
      return 'blob:sutra/brief'
    })
    URL.revokeObjectURL = vi.fn()
    const clicked: Array<string | null> = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute('download'))
    })
    try {
      render(<GeneralView detail={BRIEF} snapshot={SNAP} />)
      await screen.findByText('1 file · memory on')
      fireEvent.click(screen.getByRole('button', { name: 'Download' }))

      expect(clicked).toEqual(['pulse-landing-page.md'])
      expect(made).toHaveLength(1)
      expect(made[0].type).toBe('text/markdown')
      const text = await new Promise<string>((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result))
        r.readAsText(made[0])
      })
      expect(text).toBe(
        '# Your brief\n\nWritten for Pulse.\n\n## Goal\n\nOne screen.\nThe warm palette.\n\n## Tone\n\nPlain and direct.\n',
      )
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:sutra/brief')
      // a download is built in the browser: no request was made for it
      expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
    } finally {
      URL.createObjectURL = saved.create
      URL.revokeObjectURL = saved.revoke
      vi.restoreAllMocks()
    }
  })
})
