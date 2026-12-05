import {
  addFile,
  addMemoryLine,
  deleteMemoryLine,
  deptFromSnapshot,
  fetchContext,
  fetchFiles,
  fetchInstructions,
  fetchMemory,
  mapContext,
  mapFiles,
  mapInstructions,
  mapMemory,
  patchFile,
  putMemory,
  removeAllFiles,
  removeFile,
  resolveDept,
  saveInstructions,
  setMemoryEnabled,
} from '../api/projectContext'

/* ---------------- fixtures: the exact wire shapes the backend sends ---------------- */

const RAW_FILES = {
  files: [
    { id: 'pf_000000000001', name: 'brief.md', kind: 'text', size: 2048, chars: 1860, enabled: true, added_at: '2026-11-02T10:00:00Z', reference_only: false },
    { id: 'pf_000000000002', name: 'brand.pdf', kind: 'pdf', size: 51234, chars: 0, enabled: false, added_at: '2026-11-02T10:05:00Z', reference_only: true },
  ],
  totals: { files: 2, bytes: 53282, chars: 1860 },
  mode: 'whole',
  limits: { max_files: 50, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000, chat_block_chars: 1, run_block_chars: 1, attached_chars: 1 },
}
const RAW_INSTR = { text: 'Keep it plain.', rev: 'abc123', updated_at: '2026-11-02T10:10:00Z', max_chars: 4000 }
const RAW_MEM = {
  enabled: true,
  entries: [{ n: 2, text: 'British English.', source: 'owner', at: '2026-11-01T09:00:00Z', ref: '', on: true }],
  rev: 'memrev01',
  max_entries: 30,
  entry_chars: 300,
}
const RAW_CTX = {
  off: false,
  mode: 'whole',
  sig: 'sig1',
  chat_stable: 'Project: Pulse',
  chat_context: '',
  run_block: 'Run block',
  parts: [{ name: 'brief.md', chars: 1860, cut: false, mode: 'whole' }],
  files_used: ['brief.md'],
  files_total: 2,
  memory_on: true,
  sizes: { chat_stable: 14, chat_context: 0, run_block: 9 },
}

/* ---------------- pure mappers: a broken field mapping fails here ---------------- */

describe('mappers (snake_case wire -> camelCase UI)', () => {
  it('maps files, totals, mode and every limit', () => {
    const v = mapFiles(RAW_FILES)
    expect(v.files).toHaveLength(2)
    expect(v.files[0]).toEqual({ id: 'pf_000000000001', name: 'brief.md', kind: 'text', size: 2048, chars: 1860, enabled: true, addedAt: '2026-11-02T10:00:00Z', referenceOnly: false })
    expect(v.files[1].referenceOnly).toBe(true) // reference_only -> referenceOnly
    expect(v.mode).toBe('whole')
    expect(v.limits).toEqual({ maxFiles: 50, maxBytes: 20971520, maxChars: 400000, instructionsChars: 4000, memoryEntries: 30, entryChars: 300, wholeChars: 50000 })
  })

  it('maps instructions incl. updated_at and max_chars', () => {
    expect(mapInstructions(RAW_INSTR)).toEqual({ text: 'Keep it plain.', rev: 'abc123', updatedAt: '2026-11-02T10:10:00Z', maxChars: 4000 })
  })

  it('maps memory entries (newest-first order preserved) and caps', () => {
    const m = mapMemory(RAW_MEM)
    expect(m.enabled).toBe(true)
    expect(m.entries[0]).toEqual({ n: 2, text: 'British English.', source: 'owner', at: '2026-11-01T09:00:00Z', ref: '', on: true })
    expect(m.maxEntries).toBe(30)
    expect(m.entryChars).toBe(300)
  })

  it('maps the preview incl. sizes and parts', () => {
    const c = mapContext(RAW_CTX)
    expect(c.off).toBe(false)
    expect(c.chatStable).toBe('Project: Pulse')
    expect(c.runBlock).toBe('Run block')
    expect(c.filesUsed).toEqual(['brief.md'])
    expect(c.filesTotal).toBe(2)
    expect(c.memoryOn).toBe(true)
    expect(c.sizes).toEqual({ chatStable: 14, chatContext: 0, runBlock: 9 })
    expect(c.parts[0]).toEqual({ name: 'brief.md', chars: 1860, cut: false, mode: 'whole' })
  })
})

/* ---------------- dept resolution: prj_ run id -> team dept slug ---------------- */

describe('deptFromSnapshot', () => {
  it("reads the team from the plan's first step", () => {
    expect(deptFromSnapshot({ caps: { plan: [{ ref: 'a1', dept: 'pulse' }, { ref: 'a2', dept: 'pulse' }] } })).toBe('pulse')
  })
  it('skips steps with no dept, and is null when the plan is empty or absent', () => {
    expect(deptFromSnapshot({ caps: { plan: [{ ref: 'a1' }, { ref: 'a2', dept: 'web' }] } })).toBe('web')
    expect(deptFromSnapshot({ caps: { plan: [] } })).toBeNull()
    expect(deptFromSnapshot({})).toBeNull()
    expect(deptFromSnapshot(null)).toBeNull()
  })
})

describe('resolveDept', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('uses an explicit deptId and does not touch the network', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    expect(await resolveDept({ id: 'prj_abc', deptId: 'pulse' })).toBe('pulse')
    expect(f).not.toHaveBeenCalled()
  })

  it("resolves the team from the run snapshot's caps", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ caps: { plan: [{ ref: 'a1', dept: 'pulse' }] } }) })
    vi.stubGlobal('fetch', f)
    expect(await resolveDept({ id: 'prj_abc123' })).toBe('pulse')
    expect(f.mock.calls[0][0]).toBe('/api/projects/prj_abc123')
  })

  it('falls back to the project id when the snapshot has no team', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ caps: {} }) }))
    expect(await resolveDept({ id: 'prj_zzz' })).toBe('prj_zzz')
  })

  it('falls back to the project id when the snapshot read fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: 'no' } }) }))
    expect(await resolveDept({ id: 'prj_gone' })).toBe('prj_gone')
  })
})

/* ---------------- reads/writes: exact method + path + body ---------------- */

interface Init {
  method?: string
  body?: string
}
function stub(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
  vi.stubGlobal('fetch', f)
  return f
}
const lastCall = (f: ReturnType<typeof vi.fn>): { url: string; method: string; body: unknown } => {
  const [url, init] = f.mock.calls[f.mock.calls.length - 1] as [string, Init]
  return { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined }
}

describe('reads', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('GET /api/teams/{dept}/files -> mapped', async () => {
    const f = stub(200, RAW_FILES)
    const v = await fetchFiles('pulse')
    expect(lastCall(f)).toMatchObject({ url: '/api/teams/pulse/files', method: 'GET' })
    expect(v.files[0].name).toBe('brief.md')
  })

  it('GET /api/teams/{dept}/instructions -> mapped', async () => {
    const f = stub(200, RAW_INSTR)
    expect((await fetchInstructions('pulse')).rev).toBe('abc123')
    expect(lastCall(f).url).toBe('/api/teams/pulse/instructions')
  })

  it('GET /api/teams/{dept}/memory -> mapped', async () => {
    const f = stub(200, RAW_MEM)
    expect((await fetchMemory('pulse')).entries).toHaveLength(1)
    expect(lastCall(f).url).toBe('/api/teams/pulse/memory')
  })

  it('GET /api/teams/{dept}/context (+message) -> mapped', async () => {
    const f = stub(200, RAW_CTX)
    await fetchContext('pulse')
    expect(lastCall(f).url).toBe('/api/teams/pulse/context')
    await fetchContext('pulse', 'hi there')
    expect(lastCall(f).url).toBe('/api/teams/pulse/context?message=hi%20there')
  })

  it('encodes a dept with reserved characters', async () => {
    const f = stub(200, RAW_FILES)
    await fetchFiles('prj_abc 1')
    expect(lastCall(f).url).toBe('/api/teams/prj_abc%201/files')
  })
})

describe('writes (none cost model quota)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('addFile POSTs {name, content_b64}', async () => {
    const f = stub(201, RAW_FILES.files[0])
    const file = await addFile('pulse', { name: 'brief.md', contentB64: 'IyBCcmllZg==' })
    expect(lastCall(f)).toEqual({ url: '/api/teams/pulse/files', method: 'POST', body: { name: 'brief.md', content_b64: 'IyBCcmllZg==' } })
    expect(file.id).toBe('pf_000000000001')
  })

  it('patchFile PATCHes the switch, and a rename, by file id', async () => {
    const f = stub(200, { ...RAW_FILES.files[0], enabled: false })
    await patchFile('pulse', 'pf_000000000001', { enabled: false })
    expect(lastCall(f)).toEqual({ url: '/api/teams/pulse/files/pf_000000000001', method: 'PATCH', body: { enabled: false } })
    stub(200, RAW_FILES.files[0])
    await patchFile('pulse', 'pf_000000000001', { name: 'overview.md' })
    expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ name: 'overview.md' }) })
  })

  it('removeFile DELETEs one, removeAllFiles DELETEs the collection', async () => {
    const f = stub(204, {})
    await removeFile('pulse', 'pf_000000000002')
    expect(lastCall(f)).toMatchObject({ url: '/api/teams/pulse/files/pf_000000000002', method: 'DELETE' })
    await removeAllFiles('pulse')
    expect(lastCall(f)).toMatchObject({ url: '/api/teams/pulse/files', method: 'DELETE' })
  })

  it('saveInstructions PUTs {text, rev} (rev only when given)', async () => {
    const f = stub(200, RAW_INSTR)
    await saveInstructions('pulse', 'New text', 'abc123')
    expect(lastCall(f)).toEqual({ url: '/api/teams/pulse/instructions', method: 'PUT', body: { text: 'New text', rev: 'abc123' } })
    await saveInstructions('pulse', 'No rev')
    expect(lastCall(f).body).toEqual({ text: 'No rev' })
  })

  it('setMemoryEnabled PUTs the settings', async () => {
    const f = stub(200, { ...RAW_MEM, enabled: false })
    await setMemoryEnabled('pulse', false)
    expect(lastCall(f)).toEqual({ url: '/api/teams/pulse/memory/settings', method: 'PUT', body: { enabled: false } })
  })

  it('addMemoryLine POSTs {text}; deleteMemoryLine DELETEs by n', async () => {
    const f = stub(201, RAW_MEM.entries[0])
    await addMemoryLine('pulse', 'Remember this')
    expect(lastCall(f)).toEqual({ url: '/api/teams/pulse/memory', method: 'POST', body: { text: 'Remember this' } })
    stub(200, RAW_MEM)
    await deleteMemoryLine('pulse', 2)
    expect(lastCall(globalThis.fetch as ReturnType<typeof vi.fn>)).toMatchObject({ url: '/api/teams/pulse/memory/2', method: 'DELETE' })
  })

  it('putMemory PUTs the whole list with rev', async () => {
    const f = stub(200, RAW_MEM)
    await putMemory('pulse', [{ n: 2, text: 'British English.', on: false }], 'memrev01')
    expect(lastCall(f)).toEqual({ url: '/api/teams/pulse/memory', method: 'PUT', body: { entries: [{ n: 2, text: 'British English.', on: false }], rev: 'memrev01' } })
  })
})
