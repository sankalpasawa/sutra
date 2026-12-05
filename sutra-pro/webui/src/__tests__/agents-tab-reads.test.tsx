/** The agent lists (the chat's Agents tab and the team's Agent view) read GET /api/teams/{dept}/agents and show an honest
 *  empty / error state: never a sample agent, never a note that waits for a flag. Exact URLs. */
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentsTab } from '../components/chat/AgentsTab'
import { TeamAgents } from '../components/session/TeamAgents'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

let h: Harness
afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

describe('AgentsTab', () => {
  it('with no team it says so and asks for nothing', () => {
    h = routeFetch({})
    render(<AgentsTab onOpen={() => {}} />)
    expect(screen.getByText('This chat is not tied to a team, so it has no agents.')).toBeInTheDocument()
    expect(h.calls()).toEqual([])
  })

  it('a team with no agents reads its URL and says "no agent chats yet"', async () => {
    h = routeFetch({ 'GET /api/teams/web/agents': [] })
    render(<AgentsTab deptId="web" onOpen={() => {}} />)
    expect(await screen.findByText('This team has no agent chats yet.')).toBeInTheDocument()
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/teams/web/agents'])
  })

  it('a failed read shows the error and no agent', async () => {
    h = routeFetch({ 'GET /api/teams/web/agents': () => errorEnvelope(500, 'internal', 'The agents could not be listed.') })
    render(<AgentsTab deptId="web" onOpen={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The agents could not be listed.')
  })
})

describe('TeamAgents', () => {
  it('reads GET /api/teams/{dept}/agents?run= with the run, and shows an empty team honestly', async () => {
    h = routeFetch({ 'GET /api/teams/web/agents?run=r1': [] })
    render(<TeamAgents deptId="web" runId="r1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Finding the agents…')
    expect(await screen.findByText('This team has no agents yet.')).toBeInTheDocument()
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/teams/web/agents?run=r1'])
  })

  it('a failed read shows the server’s words with Try again', async () => {
    h = routeFetch({ 'GET /api/teams/web/agents': () => errorEnvelope(500, 'internal', 'No agents today.') })
    render(<TeamAgents deptId="web" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('No agents today.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
