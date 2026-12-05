import { answerDecision } from '../api/live'

describe('answerDecision', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch() {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it("posts a step question's 1-based option to its answer route", async () => {
    const f = stubFetch()
    await answerDecision({ kind: 'question', projectId: 'prj_inbox', id: '42' }, 1)
    expect(f).toHaveBeenCalledWith(
      '/api/projects/prj_inbox/questions/42/answer',
      expect.objectContaining({ method: 'POST', body: '{"option":2}' }),
    )
  })

  it('posts an approval decision by name', async () => {
    const f = stubFetch()
    await answerDecision({ kind: 'approval', projectId: 'prj_inbox', id: 'apv_1' }, 2)
    expect(f).toHaveBeenCalledWith(
      '/api/projects/prj_inbox/approvals/apv_1',
      expect.objectContaining({ method: 'POST', body: '{"decision":"deny"}' }),
    )
  })
})
