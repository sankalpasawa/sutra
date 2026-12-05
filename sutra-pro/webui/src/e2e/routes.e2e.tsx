/** E2E ROUTE GATE — every screen of the migrated app, rendered against a REAL server.
 *
 *  Each route must render its own screen from live data and must NOT fall into the route
 *  error boundary. An empty backend is fine (an honest empty state still renders); a crash,
 *  a failed mapper or a missing endpoint is not. READS ONLY — no control is clicked, so this
 *  never starts a run or spends model quota.
 *
 *  Run: `E2E_BASE=http://127.0.0.1:8782 npm run test:e2e` */
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { fetchVaultTree } from '../api/live'
import type { VaultNode } from '../api/types'
import { junkIn } from '../test/junkText'
import { E2E_ON } from './setup'

/** What RouteErrorBoundary shows when a screen throws (components/RouteErrorBoundary.tsx). */
const CRASH = /This screen hit a snag/i

const ROUTES: { path: string; feature: string; expect: RegExp }[] = [
  { path: '/', feature: 'Start (org chat + composer)', expect: /What should we make next\?/i },
  { path: '/attention', feature: 'Attention front door', expect: /Attention/i },
  { path: '/agent-org', feature: 'Agent Org (graph + org chart)', expect: /Agent Org|org|workflow/i },
  { path: '/work', feature: 'Work / history', expect: /Work/i },
  { path: '/recipes', feature: 'Recipes', expect: /Recipes/i },
  { path: '/library', feature: 'Library', expect: /Library/i },
  { path: '/vault', feature: 'Vault', expect: /Vault|note|document/i },
  { path: '/settings', feature: 'Settings & logs', expect: /Settings/i },
  { path: '/logs', feature: 'Logs & diagnostics', expect: /Logs/i },
  { path: '/raw', feature: 'Raw AI chat debugger', expect: /Raw AI chat/i },
  { path: '/new', feature: 'New project', expect: /project/i },
  { path: '/chat/cs_org', feature: 'Chat page (org session)', expect: /./ },
  // the native team page: any team there is, or the honest "no team called" page on a fresh install (never a crash)
  { path: '/team/web-design', feature: 'Team page', expect: /./ },
]

describe.skipIf(!E2E_ON)('E2E route gate — every screen renders against a live backend', () => {
  it.each(ROUTES)('$feature renders at $path', async ({ path, expect: want }) => {
    const { container } = render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    )
    // let the screen's live reads settle
    await waitFor(() => expect(container.querySelector('main, .vault, .proj')).toBeTruthy(), { timeout: 10000 })
    expect(screen.queryByText(CRASH)).toBeNull()
    await waitFor(() => expect(document.body.textContent ?? '').toMatch(want), { timeout: 10000 })
    // let the screen's reads land, then read the page the way a person does: no [object Object], NaN, undefined or raw markdown
    await new Promise((r) => setTimeout(r, 1500))
    expect(junkIn(document.body), 'junk text on the page, drawn from the real server').toEqual([])
  })
})

/** The first real note of the Vault tree (depth-first), or '' on a machine whose vault is empty. */
function firstNote(nodes: VaultNode[]): string {
  for (const n of nodes) {
    if (n.kind === 'note' && n.noteId) return n.noteId
    const inner = firstNote(n.children ?? [])
    if (inner) return inner
  }
  return ''
}

describe.skipIf(!E2E_ON)('E2E route gate — a real Vault note prints no junk (the breadcrumb once read [object Object])', () => {
  it('opens the first note of the real tree at /vault?note= and reads it', async () => {
    const id = firstNote((await fetchVaultTree()).roots)
    if (!id) return // an empty vault: nothing to open
    const { container } = render(
      <MemoryRouter initialEntries={[`/vault?note=${encodeURIComponent(id)}`]}>
        <App />
      </MemoryRouter>,
    )
    await waitFor(() => expect(container.querySelector('.vault')).toBeTruthy(), { timeout: 10000 })
    expect(screen.queryByText(CRASH)).toBeNull()
    await waitFor(() => expect(container.querySelector('h1')).toBeTruthy(), { timeout: 10000 })
    await new Promise((r) => setTimeout(r, 1500))
    expect(junkIn(document.body), 'junk text on the note, drawn from the real server').toEqual([])
  })
})
