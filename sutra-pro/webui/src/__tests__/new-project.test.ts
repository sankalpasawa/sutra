import {
  FAILED,
  MAX_FILE_BYTES,
  RefusedError,
  addProjectFile,
  canCreate,
  checkFileType,
  checkFiles,
  cleanName,
  createTeam,
  desktopFolderPicker,
  KIND_TILE,
  fileKind,
  fileLine,
  fileSize,
  filesOf,
  firstProjectId,
  hasFiles,
  mapStartAccepted,
  mapTeamMade,
  newClientId,
  planFailureOf,
  readBase64,
  refusalOf,
  savedIn,
  startBody,
  startFirstRequest,
  teamBody,
} from '../api/newProject'
import type { FormInput } from '../api/newProject'
import { ApiError } from '../api/client'

const form = (over: Partial<FormInput> = {}): FormInput => ({
  name: 'Pulse',
  folder: '',
  access: null,
  editingFolder: false,
  brief: '',
  ...over,
})

describe('canCreate (D426: Create stays disabled until a name is typed)', () => {
  it('needs a name of 1 to 80 characters after whitespace is collapsed', () => {
    expect(canCreate(form({ name: '' }))).toBe(false)
    expect(canCreate(form({ name: '   \n ' }))).toBe(false)
    expect(canCreate(form({ name: 'Pulse' }))).toBe(true)
    expect(canCreate(form({ name: 'x'.repeat(80) }))).toBe(true)
    expect(canCreate(form({ name: 'x'.repeat(81) }))).toBe(false)
    expect(canCreate(form({ name: `  ${'x'.repeat(79)}   y ` }))).toBe(false) // 81 once collapsed
  })

  it('waits for the trust answer when a folder is picked, and for an open path field', () => {
    expect(canCreate(form({ folder: '~/work/pulse', access: null }))).toBe(false)
    expect(canCreate(form({ folder: '~/work/pulse', access: 'read' }))).toBe(true)
    expect(canCreate(form({ editingFolder: true }))).toBe(false)
  })

  // mutation: `brief.length > BRIEF_CHARS` -> `brief.length > BRIEF_CHARS + 1` (the 200001-character case goes green)
  it('takes a first request of up to 200000 characters (D638: was 8000), and not while busy', () => {
    expect(canCreate(form({ brief: 'x'.repeat(8289) }))).toBe(true) // the Pulse brief that was cut
    expect(canCreate(form({ brief: 'x'.repeat(200000) }))).toBe(true)
    expect(canCreate(form({ brief: 'x'.repeat(200001) }))).toBe(false)
    expect(canCreate(form({ brief: '' }))).toBe(true)
    expect(canCreate(form({ busy: true }))).toBe(false)
  })
})

describe('teamBody (POST /api/teams, as the old box builds it)', () => {
  it('sends only the collapsed name when there is no folder: the server makes Documents/Sutra Pro/<name>', () => {
    expect(teamBody('  Pulse   pilot ', '', null)).toEqual({ name: 'Pulse pilot' })
    expect(teamBody('Pulse', '   ', 'read')).toEqual({ name: 'Pulse' })
  })

  it('sends the folder with the trust answer, edit when none was given', () => {
    expect(teamBody('Pulse', ' ~/work/pulse ', 'read')).toEqual({ name: 'Pulse', folder: '~/work/pulse', access: 'read' })
    expect(teamBody('Pulse', '~/work/pulse', 'edit')).toEqual({ name: 'Pulse', folder: '~/work/pulse', access: 'edit' })
    expect(teamBody('Pulse', '~/work/pulse', null)).toEqual({ name: 'Pulse', folder: '~/work/pulse', access: 'edit' })
  })

  it('never carries a field TeamIn does not have', () => {
    const keys = Object.keys(teamBody('Pulse', '~/work/pulse', 'edit'))
    expect(keys.every((k) => ['name', 'folder', 'access'].includes(k))).toBe(true)
  })
})

describe('startBody (POST /api/projects: StartBody)', () => {
  it('is null with no first request', () => {
    expect(startBody('  \n', 'abcdefgh12', 'pulse', 12.5)).toBeNull()
  })

  // mutation: spread `usd_budget: usd` into the body unconditionally -> the first expectation gains `usd_budget: null`
  it('carries the trimmed words, the client_id, the team, and the dollars only when the owner set an amount', () => {
    expect(startBody('  A landing page \n', 'abcdefgh12', 'pulse')).toEqual({ client_id: 'abcdefgh12', text: 'A landing page', team_id: 'pulse' })
    expect(startBody('A landing page', 'abcdefgh12', 'pulse', null)).toEqual({ client_id: 'abcdefgh12', text: 'A landing page', team_id: 'pulse' })
    expect(startBody('A landing page', 'abcdefgh12', 'pulse', 12.5)).toEqual({
      client_id: 'abcdefgh12',
      text: 'A landing page',
      team_id: 'pulse',
      usd_budget: 12.5,
    })
  })

  // mutation: leave `team_id` out of the body again -> the first request is planned in whatever team the planner picks, and this fails
  it('always names the team the request belongs to, whatever id the server made', () => {
    expect(startBody('x', 'abcdefgh12', 'pulse-2')).toMatchObject({ team_id: 'pulse-2' })
    expect(startBody('x', 'abcdefgh12', 'web-design')).toMatchObject({ team_id: 'web-design' })
  })

  // mutation: add `budget` (work credits) to the body again -> the exact key list differs
  it('never sends a name, a folder or work credits: StartBody is closed', () => {
    expect(Object.keys(startBody('x', 'abcdefgh12', 'pulse', 5) ?? {}).sort()).toEqual(['client_id', 'team_id', 'text', 'usd_budget'])
  })

  it('makes client_ids the server accepts', () => {
    for (let i = 0; i < 20; i += 1) expect(newClientId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(newClientId()).not.toBe(newClientId())
  })
})

describe('words', () => {
  it('collapses a name like the server', () => {
    expect(cleanName('  Pulse \t\n pilot  ')).toBe('Pulse pilot')
  })

  it('says where a project with no folder keeps its work', () => {
    expect(savedIn('Pulse', false)).toBe('Saved in Documents/Sutra Pro/Pulse')
    expect(savedIn('Pulse', true)).toBe('Saved in Documents\\Sutra Pro\\Pulse')
    expect(savedIn('  ', false)).toBe('Saved in Documents/Sutra Pro, in a folder named after the project')
  })

  it('names a refused file once', () => {
    expect(fileLine('a.xlsx', 'a.xlsx: Excel and PowerPoint files cannot be attached.')).toBe(
      'a.xlsx: Excel and PowerPoint files cannot be attached.',
    )
    expect(fileLine('b.txt', 'The request was refused')).toBe('b.txt: The request was refused')
  })
})

describe('checkFiles (the server limits, before anything is read)', () => {
  it('refuses an empty file and one over 20 MB, and lets the rest go', () => {
    expect(
      checkFiles([
        { name: 'a.md', size: 10 },
        { name: 'b.md', size: 0 },
        { name: 'c.md', size: MAX_FILE_BYTES },
        { name: 'd.md', size: MAX_FILE_BYTES + 1 },
      ]),
    ).toEqual(['', 'That file is empty', '', 'Files can be up to 20 MB'])
  })

  it('stops at 50 files a project, counting only the ones that can go', () => {
    const problems = checkFiles([
      { name: 'empty.md', size: 0 },
      ...Array.from({ length: 51 }, (_, i) => ({ name: `f${i}.md`, size: 1 })),
    ])
    expect(problems.filter((p) => p === '').length).toBe(50)
    expect(problems[51]).toBe('A project can hold 50 files.')
  })

  /* The kind is checked here, before POST /api/teams makes anything (gap b): the store would refuse
     these bytes (connectors/attachments.py:128-146), so the box must refuse them first. */
  it('refuses a kind the store will not take, before anything is created', () => {
    expect(
      checkFiles([
        { name: 'sheet.xlsx', size: 10 },
        { name: 'deck.pptx', size: 10 },
        { name: 'old.doc', size: 10 },
        { name: 'thing.exe', size: 10 },
        { name: 'photo.png', size: 10 },
        { name: 'notes.docx', size: 10 },
        { name: 'brief.md', size: 10 },
      ]),
    ).toEqual([
      'Excel and PowerPoint files cannot be attached. Save it as CSV or PDF, or paste the text.',
      'Excel and PowerPoint files cannot be attached. Save it as CSV or PDF, or paste the text.',
      'Save it as a .docx Word file to attach it.',
      'Only images, PDFs, Word and text files can be attached.',
      '',
      '',
      '',
    ])
  })

  it('counts a refused kind against nothing: the 50 are the files that can go', () => {
    const problems = checkFiles([
      { name: 'sheet.xlsx', size: 1 },
      ...Array.from({ length: 50 }, (_, i) => ({ name: `f${i}.md`, size: 1 })),
    ])
    expect(problems[0]).toMatch(/^Excel and PowerPoint/)
    expect(problems.filter((p) => p === '').length).toBe(50)
  })
})

describe('checkFileType (the store’s own lists, connectors/attachments.py:30-38)', () => {
  it('takes images, PDFs, Word and the text extensions', () => {
    for (const name of ['a.png', 'a.JPG', 'a.jpeg', 'a.gif', 'a.webp', 'a.pdf', 'a.docx', 'a.md', 'a.csv', 'a.py', 'a.ps1'])
      expect(checkFileType(name)).toBe('')
  })

  it('takes the four names that are text with no extension at all', () => {
    for (const name of ['Makefile', 'dockerfile', 'README', 'LICENSE']) expect(checkFileType(name)).toBe('')
    expect(checkFileType('notes')).toBe('Only images, PDFs, Word and text files can be attached.')
  })

  it('refuses Excel and PowerPoint in their own words, and .doc in its own', () => {
    for (const name of ['a.xlsx', 'a.xls', 'a.pptx', 'a.ppt'])
      expect(checkFileType(name)).toBe('Excel and PowerPoint files cannot be attached. Save it as CSV or PDF, or paste the text.')
    expect(checkFileType('a.doc')).toBe('Save it as a .docx Word file to attach it.')
  })

  it('refuses a name that usually holds a secret, and anything unknown', () => {
    for (const name of ['.env', '.env.local', 'id_rsa', 'server.pem', 'app.key', 'credentials.json', 'a.exe', 'a.zip', 'a'])
      expect(checkFileType(name)).toBe('Only images, PDFs, Word and text files can be attached.')
  })
})

describe('files dropped on the box (AttachBar.hasFiles / filesOf, attach_bar.js:70-83)', () => {
  const file = new File(['x'], 'brief.md')

  it('knows a drag that carries files from one that does not', () => {
    expect(hasFiles({ types: ['Files'] })).toBe(true)
    expect(hasFiles({ types: ['text/plain'] })).toBe(false)
    expect(hasFiles({})).toBe(false)
    expect(hasFiles(null)).toBe(false)
    expect(hasFiles('Files')).toBe(false)
  })

  it('reads the dropped files from `files`, or from `items` when there are none', () => {
    expect(filesOf({ files: [file] })).toEqual([file])
    expect(filesOf({ files: [], items: [{ kind: 'file', getAsFile: () => file }] })).toEqual([file])
    expect(filesOf({ files: [], items: [{ kind: 'string', getAsFile: () => file }] })).toBeNull()
  })

  it('is null for a drop that is not files, so the page lets the text drop happen', () => {
    expect(filesOf({ files: [] })).toBeNull()
    expect(filesOf(null)).toBeNull()
    expect(filesOf(undefined)).toBeNull()
  })
})

describe('readBase64 (the bytes of one file, create_project.js:195-203)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('gives the base64 of a file, without the data: prefix', async () => {
    await expect(readBase64(new Blob(['hello']))).resolves.toBe(btoa('hello'))
  })

  it('says so when this browser has no FileReader at all', async () => {
    vi.stubGlobal('FileReader', undefined)
    await expect(readBase64(new Blob(['hello']))).rejects.toThrow('This browser cannot read files.')
  })

  it('says so when the read itself fails', async () => {
    class Failing {
      onerror: (() => void) | null = null
      onload: (() => void) | null = null
      result = ''
      readAsDataURL(): void {
        this.onerror?.()
      }
    }
    vi.stubGlobal('FileReader', Failing)
    await expect(readBase64(new Blob(['hello']))).rejects.toThrow('That file could not be read.')
  })
})

describe('reading the answers', () => {
  it('maps POST /api/teams to the made project', () => {
    // shaped like teams.py:58 with a DepartmentOut (models.py:635)
    const made = mapTeamMade(
      {
        team: { id: 'pulse', name: 'Pulse', purpose: '', node_status: 'idle', functions: [] },
        folder: '~/Documents/Sutra Pro/Pulse',
        access: 'read',
      },
      'Pulse',
    )
    expect(made).toEqual({ id: 'pulse', name: 'Pulse', folder: '~/Documents/Sutra Pro/Pulse', access: 'read' })
  })

  it('maps both answers of POST /api/projects', () => {
    expect(mapStartAccepted({ message_id: 7, turn: 'queued', duplicate: false, client_id: 'abcdefgh12' })).toEqual({
      duplicate: false,
      turn: 'queued',
      messageId: 7,
    })
    expect(mapStartAccepted({ duplicate: true, message_id: 7, client_id: 'abcdefgh12' })).toEqual({ duplicate: true, turn: null, messageId: 7 })
  })

  // mutation: read `message_id` as any number -> a 0, a fraction or a string becomes a line id the page would ask the chat for
  it('keeps the owner’s line id only when it is a real one', () => {
    expect(mapStartAccepted({ turn: 'started', duplicate: false }).messageId).toBeNull()
    for (const bad of [0, -3, 2.5, '7', null, Number.NaN]) expect(mapStartAccepted({ message_id: bad, turn: 'started' }).messageId).toBeNull()
  })

  it('finds the started project, or nothing yet', () => {
    expect(firstProjectId([])).toBeNull()
    expect(firstProjectId(null)).toBeNull()
    expect(firstProjectId([{ id: 'prj_1', title: 'Landing page', status: 'planning' }])).toBe('prj_1')
  })
})

describe('planFailureOf (the owner’s line of a first request in the org chat)', () => {
  const line = (id: number, state: string, role = 'user', kind = 'text', text = 'x'): Record<string, unknown> => ({ id, session_id: 'cs_org', role, kind, state, text })
  const page = (...messages: Array<Record<string, unknown>>): unknown => ({ messages, next_after: messages.length ? messages[messages.length - 1].id : 0 })

  // mutation: treat `pending` or `ok` as a failure -> a plan still being drafted, or made, is called failed
  it('is null while the line is pending or ok, and when it is not in the page', () => {
    expect(planFailureOf(page(line(41, 'pending')), 41)).toBeNull()
    expect(planFailureOf(page(line(41, 'ok'), line(42, 'ok', 'agent', 'text', 'Started.')), 41)).toBeNull()
    expect(planFailureOf(page(line(43, 'error')), 41)).toBeNull()
    expect(planFailureOf(page(), 41)).toBeNull()
  })

  // mutation: look at any owner line in the page (not only this request's) -> another request's error is taken for this plan's
  it('only THIS request’s line counts: another request that failed is not this plan', () => {
    expect(planFailureOf(page(line(41, 'pending'), line(43, 'error'), line(44, 'ok', 'agent', 'error', 'Another request failed.')), 41)).toBeNull()
  })

  // mutation: return '' for a failed line, or take the first error line -> the sentence is lost or is the wrong request's
  it('says the server’s own sentence: the newest error line after the owner’s line', () => {
    const failed = page(
      line(41, 'error'),
      line(42, 'ok', 'agent', 'error', 'An earlier request could not be planned.'),
      line(43, 'ok', 'agent', 'text', 'Looking at it.'),
      line(44, 'ok', 'agent', 'error', '  No provider is ready. Sign in to one in Settings.  '),
    )
    expect(planFailureOf(failed, 41)).toBe('No provider is ready. Sign in to one in Settings.')
  })

  it('is an empty sentence when the line failed and the page holds no error line, and never reads an agent line before the owner’s', () => {
    expect(planFailureOf(page(line(41, 'error'), line(42, 'ok', 'agent', 'text', 'Hello')), 41)).toBe('')
    expect(planFailureOf(page(line(40, 'ok', 'agent', 'error', 'Older.'), line(41, 'error')), 41)).toBe('')
    expect(planFailureOf(page(line(41, 'error'), line(42, 'ok', 'user', 'error', 'Not the agent.')), 41)).toBe('')
  })

  it('reads anything that is not a page of messages as nothing', () => {
    for (const raw of [null, undefined, 'x', 7, {}, { messages: 'no' }, { messages: [null, 3, 'x'] }]) expect(planFailureOf(raw, 41)).toBeNull()
  })
})

describe('refusalOf (the app error envelope)', () => {
  it('keeps the sentence and the field a team refusal names', () => {
    const body = { error: { code: 'name_taken', message: 'A project called Pulse already exists', details: { field: 'name' } } }
    expect(refusalOf(409, body)).toEqual({ status: 409, code: 'name_taken', message: 'A project called Pulse already exists', field: 'name' })
    expect(refusalOf(422, { error: { code: 'validation', message: 'There is no folder at /nope', details: { field: 'folder' } } }).field).toBe('folder')
    expect(refusalOf(422, { error: { code: 'validation', message: 'Choose read and edit, or read only', details: { field: 'access' } } }).field).toBe('access')
  })

  it('has no field for a refusal about nothing in particular, and a plain sentence when there is none', () => {
    expect(refusalOf(422, { error: { code: 'validation', message: 'The request was refused', details: { violations: [] } } })).toMatchObject({
      field: null,
      message: 'The request was refused',
    })
    expect(refusalOf(502, '<html>')).toEqual({ status: 502, code: '', message: FAILED, field: null })
  })
})

describe('the desktop folder dialog', () => {
  it('is used when the desktop app offers it, and gives the chosen path', async () => {
    const pick = desktopFolderPicker({ sutraDesktop: { chooseFolder: () => Promise.resolve(' ~/work/pulse ') } })
    expect(pick).not.toBeNull()
    expect(await pick?.()).toBe('~/work/pulse')
    const closed = desktopFolderPicker({ sutraDesktop: { chooseFolder: () => Promise.resolve(null) } })
    expect(await closed?.()).toBeNull()
  })

  it('is absent in a browser', () => {
    expect(desktopFolderPicker({})).toBeNull()
    expect(desktopFolderPicker(undefined)).toBeNull()
  })
})

describe('the calls (fetch stubbed; no server is reached)', () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  let answer: () => Response

  beforeEach(() => {
    calls.length = 0
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return Promise.resolve(answer())
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  it('POST /api/teams carries the token and exactly the TeamIn body', async () => {
    answer = () => json(201, { team: { id: 'pulse', name: 'Pulse' }, folder: '~/work/pulse', access: 'edit' })
    const made = await createTeam({ name: 'Pulse', folder: '~/work/pulse', access: 'edit' })
    expect(made).toEqual({ id: 'pulse', name: 'Pulse', folder: '~/work/pulse', access: 'edit' })
    expect(calls[0].url).toBe('/api/teams')
    expect(calls[0].init.method).toBe('POST')
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers['X-Sutra-Token']).toBeTruthy()
    expect(headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'Pulse', folder: '~/work/pulse', access: 'edit' })
  })

  it('a refusal comes back with its sentence and field, still an ApiError', async () => {
    answer = () => json(409, { error: { code: 'name_taken', message: 'A project called Pulse already exists', details: { field: 'name' } } })
    const err = await createTeam({ name: 'Pulse' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(RefusedError)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, code: 'name_taken', field: 'name', message: 'A project called Pulse already exists' })
  })

  it('POST /api/teams/{id}/files sends the name and the base64 bytes', async () => {
    answer = () => json(201, { id: 'pf_0123456789ab', name: 'brief.md', kind: 'text', size: 5, chars: 5, enabled: true })
    await addProjectFile('pulse', 'brief.md', 'aGVsbG8=')
    expect(calls[0].url).toBe('/api/teams/pulse/files')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'brief.md', content_b64: 'aGVsbG8=' })
  })

  it('POST /api/projects sends the StartBody and reads the 202', async () => {
    answer = () => json(202, { message_id: 3, turn: 'started', duplicate: false, client_id: 'abcdefgh12' })
    const accepted = await startFirstRequest({ client_id: 'abcdefgh12', text: 'A landing page', team_id: 'pulse', usd_budget: 12.5 })
    expect(accepted).toEqual({ duplicate: false, turn: 'started', messageId: 3 })
    expect(calls[0].url).toBe('/api/projects')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ client_id: 'abcdefgh12', text: 'A landing page', team_id: 'pulse', usd_budget: 12.5 })
  })

  it('a failed connection is the plain sentence', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const err = await startFirstRequest({ client_id: 'abcdefgh12', text: 'x', team_id: 'pulse' }).catch((e: unknown) => e)
    expect(err).toMatchObject({ status: 0, code: 'network', message: FAILED })
  })
})

/* ---------------- what a chip says about a file (attach_bar.js:42-50) ---------------- */

describe('fileSize — AttachBar.size', () => {
  it('counts bytes whole and KB/MB to one decimal, stepping at 1024', () => {
    expect(fileSize(0)).toBe('0 B')
    expect(fileSize(500)).toBe('500 B')
    expect(fileSize(1023)).toBe('1023 B')
    expect(fileSize(1024)).toBe('1.0 KB')
    expect(fileSize(2048)).toBe('2.0 KB')
    expect(fileSize(1024 * 1024 - 1)).toBe('1024.0 KB')
    expect(fileSize(1024 * 1024)).toBe('1.0 MB')
    expect(fileSize(1_572_864)).toBe('1.5 MB')
    expect(fileSize(20 * 1024 * 1024)).toBe('20.0 MB') // the ceiling stays in MB
  })

  it('rounds a part of a byte and reads anything that is not a size as nothing', () => {
    expect(fileSize(0.4)).toBe('0 B')
    expect(fileSize(-5)).toBe('0 B')
    expect(fileSize(Number.NaN)).toBe('0 B')
    expect(fileSize(Number.POSITIVE_INFINITY)).toBe('0 B')
  })
})

describe('fileKind and its tile — AttachBar.kindOf, TILE', () => {
  it('reads the kind off the name: image, pdf, else text', () => {
    for (const name of ['shot.png', 'shot.PNG', 'shot.jpg', 'shot.jpeg', 'a.gif', 'a.webp']) expect(fileKind(name)).toBe('image')
    expect(fileKind('deck.pdf')).toBe('pdf')
    expect(fileKind('deck.PDF')).toBe('pdf')
    for (const name of ['brief.md', 'notes.docx', 'rows.csv', 'Makefile', 'x.pdf.txt']) expect(fileKind(name)).toBe('text')
  })

  it('gives each kind its three letters', () => {
    expect(KIND_TILE[fileKind('shot.png')]).toBe('IMG')
    expect(KIND_TILE[fileKind('deck.pdf')]).toBe('PDF')
    expect(KIND_TILE[fileKind('brief.md')]).toBe('TXT')
  })
})
