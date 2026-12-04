import {
  blockedReason,
  bytesToBase64,
  carryRefs,
  promoteToProject,
  uploadAttachment,
  uploadPath,
  uploadRefusal,
} from '../api/attachments'
import type { ComposerFile } from '../api/attachments'

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('attachments pure helpers (parity with start_files.js)', () => {
  it('uploadPath goes to the picked team, else the org chat', () => {
    expect(uploadPath('landing')).toBe('/api/teams/landing/attachments')
    expect(uploadPath('')).toBe('/api/chats/cs_org/attachments')
  })

  it('bytesToBase64 encodes bytes (chunked)', () => {
    expect(bytesToBase64(new Uint8Array([104, 105]))).toBe('aGk=') // "hi"
  })

  it('carryRefs sends only ready files, as {id, name}', () => {
    const files: ComposerFile[] = [
      { key: 'a', name: 'a.pdf', size: 1, status: 'ready', id: 'h1' },
      { key: 'b', name: 'b.png', size: 1, status: 'uploading' },
      { key: 'c', name: 'c.txt', size: 1, status: 'error' },
    ]
    expect(carryRefs(files)).toEqual([{ id: 'h1', name: 'a.pdf' }])
  })

  it('blockedReason holds the send while a file is uploading or failed, else is empty', () => {
    expect(blockedReason([{ key: 'a', name: 'a', size: 1, status: 'uploading' }])).toMatch(/still uploading/)
    expect(blockedReason([{ key: 'a', name: 'a', size: 1, status: 'error' }])).toMatch(/could not be attached/)
    expect(blockedReason([{ key: 'a', name: 'a', size: 1, status: 'ready', id: 'h' }])).toBe('')
  })

  it('uploadRefusal reads the server status into the owner words', () => {
    expect(uploadRefusal(404, undefined)).toMatch(/no longer stored/)
    expect(uploadRefusal(409, undefined)).toMatch(/team is working/)
    expect(uploadRefusal(403, 'gone')).toBe('gone')
    expect(uploadRefusal(500, '')).toMatch(/did not work/)
  })
})

describe('attachments network calls', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('uploadAttachment POSTs {name, content_b64} to the team store and returns the ref', async () => {
    const ref = { id: 'a'.repeat(64), name: 'brief.pdf', kind: 'pdf', size: 12 }
    const f = vi.fn().mockResolvedValue(json(200, ref))
    vi.stubGlobal('fetch', f)
    const got = await uploadAttachment('landing', 'brief.pdf', 'Zm9v')
    expect(f).toHaveBeenCalledWith(
      '/api/teams/landing/attachments',
      expect.objectContaining({ method: 'POST', body: '{"name":"brief.pdf","content_b64":"Zm9v"}' }),
    )
    expect(got).toEqual(ref)
  })

  it('uploadAttachment with no project posts to the org chat store', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { id: 'b'.repeat(64), name: 'n.txt', kind: 'text', size: 1 }))
    vi.stubGlobal('fetch', f)
    await uploadAttachment('', 'n.txt', 'Zm9v')
    expect(f).toHaveBeenCalledWith('/api/chats/cs_org/attachments', expect.objectContaining({ method: 'POST' }))
  })

  it('promoteToProject POSTs {attachment_id, name} to the project files/promote route', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { id: 'pf_000000000000', name: 'brief.pdf' }))
    vi.stubGlobal('fetch', f)
    await promoteToProject('landing', 'a'.repeat(64), 'brief.pdf')
    expect(f).toHaveBeenCalledWith(
      '/api/teams/landing/files/promote',
      expect.objectContaining({ method: 'POST', body: `{"attachment_id":"${'a'.repeat(64)}","name":"brief.pdf"}` }),
    )
  })
})
