import { ApiError } from '../api/client'
import { saveAsRecipe } from '../api/recipes'

describe('saveAsRecipe (POST /api/projects/{id}/save-as-recipe — WIRE only)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(status = 200, body: unknown = {}) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('posts an empty body to the project’s save-as-recipe route with the token, and reads the draft', async () => {
    const draft = { title: 'Weekly report', body: { overview: 'Saved from a project.', procedure: ['Gather', 'Write'], specifications: [], advice: [], forbidden: [], needs: [] }, draft: true }
    const f = stubFetch(200, draft)
    const got = await saveAsRecipe('proj_123')
    const [url, init] = f.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }]
    expect(url).toBe('/api/projects/proj_123/save-as-recipe')
    expect(init.method).toBe('POST')
    expect(init.headers['X-Sutra-Token']).toEqual(expect.any(String))
    expect(JSON.parse(String(init.body))).toEqual({})
    expect(got).toMatchObject({ title: 'Weekly report', draft: true })
    expect(got.body.procedure).toEqual(['Gather', 'Write'])
  })

  it("surfaces the server's refusal (e.g. the project is not there) as an ApiError", async () => {
    stubFetch(404, { error: { code: 'not_found', message: 'that project was not found', details: {} } })
    await expect(saveAsRecipe('nope')).rejects.toBeInstanceOf(ApiError)
    await expect(saveAsRecipe('nope')).rejects.toMatchObject({ status: 404, message: 'that project was not found' })
  })
})
