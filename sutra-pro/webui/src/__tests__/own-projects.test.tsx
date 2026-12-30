/** Which teams are a project, and what a part of a project is called: one rule for the sidebar and for every list that offers projects. */
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useOwnProjects } from '../hooks/useOwnProjects'
import { useTeams } from '../hooks/useSettings'
import { routeFetch } from '../test/liveHarness'
import type { Harness, Json } from '../test/liveHarness'
import { dept } from '../test/sidebarKit'

const PRJ = 'prj_0a1b2c3d4e5f'
const SECTIONS = { version: 2, sections: [{ id: 'sec_1', name: 'Studio', teams: ['look'], collapsed: false, archived: false }], archived_teams: [] }
const TEAMS = [dept('shop', 'Shop'), { ...dept('words', 'Words'), project_id: PRJ }, { ...dept('look', 'Look'), project_id: PRJ }]
let net: Harness
afterEach(() => net.restore())
const reads = (status: string): Record<string, Json> => ({
  'GET /api/departments': TEAMS,
  'GET /api/needs-you': [],
  'GET /api/sections': SECTIONS,
  'GET /api/projects': [{ id: PRJ, title: 'Website refresh', status, paused: false }],
})

it('a team that shares a project stands inside of it and has its name before its own; one that you filed yourself stands alone', async () => {
  net = routeFetch(reads('running'))
  const { result } = renderHook(() => useOwnProjects())
  await waitFor(() => expect(result.current.plans.map((p) => p.name)).toEqual(['Website refresh']))
  await waitFor(() => expect(result.current.alone.map((t) => t.name)).toEqual(['Shop', 'Look']))
  expect(result.current.teams.map(result.current.nameOf)).toEqual(['Shop', 'Website refresh, Words', 'Look'])
})

it('the lists of Settings have the same names', async () => {
  net = routeFetch(reads('running'))
  const { result } = renderHook(() => useTeams())
  await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', data: [{ id: 'shop', name: 'Shop' }, { id: 'words', name: 'Website refresh, Words' }, { id: 'look', name: 'Look' }] }))
})
