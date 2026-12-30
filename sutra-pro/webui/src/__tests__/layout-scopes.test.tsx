import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import config from '../../scripts/layout/config.mjs'
import { loadScope } from '../../scripts/layout/fixture-server.mjs'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { LIVE_FIXTURES } from '../test/liveFixtures'
import { bootServed, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Json, RouteTable } from '../test/liveHarness'

// The webui has no @types/node, so the Node built-ins are loaded untyped (as the other layout tests do).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readdirSync } = await load('node:fs')
const { join } = await load('node:path')
const { cwd } = await load('node:process')

/** The scopes of the layout audit (src/test/fixtures/layout-scopes, scripts/layout/steps.mjs): the answers to the two writes New project makes (the team, then the first request to it) and the reads
 *  that differ after them. The audit draws the page of a refused request from THESE answers, so they must be the ones the app understands. */

const dir = join(cwd(), 'src', 'test', 'fixtures', config.scopeDir)
const scoped = config.interactions.filter((it) => it.scopes?.length)
const scope = (...names: string[]) => loadScope(dir, names)

describe('the scope files', () => {
  it('every scope an interaction names exists and is well formed, and no file is left that no interaction names', () => {
    const named = new Set<string>()
    for (const it of scoped) {
      expect(() => loadScope(dir, it.scopes!), it.name).not.toThrow()
      for (const n of it.scopes!) named.add(n)
    }
    const files = readdirSync(dir).filter((f: string) => f.endsWith('.json')).map((f: string) => f.slice(0, -'.json'.length))
    expect([...named].sort()).toEqual(files.sort())
  })

  it('allow exactly the two writes Create makes, and no other: POST /api/teams and POST /api/say (D708)', () => {
    const keys = new Set<string>()
    for (const it of scoped) for (const k of scope(...it.scopes!).writes.keys()) keys.add(k)
    expect([...keys].sort()).toEqual(['POST /api/say', 'POST /api/teams'])
  })
})

describe('how the run uses a scope', () => {
  it('run.mjs sets the scope of a page before it and clears it in a finally after it, whatever became of the page; and permits writes only from the scope', async () => {
    const run: string = (await load('node:fs')).readFileSync(join(cwd(), 'scripts', 'layout', 'run.mjs'), 'utf8')
    expect(run).toMatch(/const scope = fixtureServer && spec\.scopes\.length \? loadScope\(scopesDir, spec\.scopes\) : null/)
    expect(run).toMatch(/fixtureServer\?\.scope\(scope\)[\s\S]*try \{[\s\S]*allowWrites: scope \? \[\.\.\.scope\.writes\.keys\(\)\] : \[\][\s\S]*\} finally \{\s*fixtureServer\?\.scope\(null\)/)
    expect(run).toMatch(/for \(const f of unmadeWrites\(scope \? scope\.writes\.keys\(\) : \[\], log\.allowed\)\) found\.push\(\{ \.\.\.f, route \}\)/)
  })

  it('cdp.mjs clears the guard permit when a page has been measured, even when the page failed', async () => {
    const cdp: string = (await load('node:fs')).readFileSync(join(cwd(), 'scripts', 'layout', 'cdp.mjs'), 'utf8')
    expect(cdp).toMatch(/tab\.guard\.permit\(allowWrites\)\s*try \{[\s\S]*\} finally \{\s*tab\.guard\.permit\(\[\]\)/)
  })
})

describe('what the app makes of the answers', () => {
  it('the project is made, the request is refused, and the page the audit measures says both', async () => {
    const page = scoped[0]!
    const answers = scope(...page.scopes!)
    const table: RouteTable = {}
    for (const [url, body] of [...Object.entries(LIVE_FIXTURES), ...answers.reads]) table[`GET ${url}`] = body as Json
    table['POST /api/teams'] = () => jsonResponse(answers.writes.get('POST /api/teams')!.body, answers.writes.get('POST /api/teams')!.status)
    table['POST /api/say?dept=pilates-studio'] = () => jsonResponse(answers.writes.get('POST /api/say')!.body, answers.writes.get('POST /api/say')!.status)
    const unboot = bootServed()
    const net = routeFetch(table)
    render(
      <MemoryRouter initialEntries={[page.route]}>
        <NewProjectScreen />
      </MemoryRouter>,
    )
    for (const step of page.steps) {
      if ('type' in step && typeof step.type.into === 'object' && 'name' in step.type.into) fireEvent.change(screen.getByRole('textbox', { name: step.type.into.name }), { target: { value: step.type.text } })
      if ('click' in step && typeof step.click === 'object' && 'name' in step.click) fireEvent.click(screen.getByRole('button', { name: step.click.name }))
    }
    expect(await screen.findByRole('heading', { level: 1, name: 'The project is made. Your request did not reach the team.' })).toBeInTheDocument()
    expect(net.calls().filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual(['/api/teams', '/api/say?dept=pilates-studio'])
    expect(net.unmatched()).toEqual([])
    // the check the audit itself runs on this page
    expect(page.assertions!.map((a) => (0, eval)(a.expr))).toEqual([true])
    net.restore()
    unboot()
  })
})
