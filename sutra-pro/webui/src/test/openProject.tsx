/** Mounts the page of a project "as served" against the live harness: the token stands in the boot block, and `fetch` and `EventSource` are the harness's.
 *  `closeProject()` belongs in `afterEach`. Test-only. */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import { PID, projectPageRoutes } from './fixtures/project/wire'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

let open: { h: Harness; unboot: () => void } | null = null

function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
export const where = (): string => screen.getByTestId('where').textContent ?? ''

/** `query`: what stands behind the "?" of the address. `over`: routes that this test is about. */
export async function openProject(query = '', over: RouteTable = {}): Promise<Harness> {
  const unboot = bootServed()
  const h = routeFetch({ ...projectPageRoutes(), ...over })
  open = { h, unboot }
  vi.resetModules()
  const { ProjectScreen } = await import('../screens/ProjectScreen')
  render(
    <MemoryRouter initialEntries={[`/project/${PID}${query ? `?${query}` : ''}`]}>
      <Where />
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
        <Route path="*" element={<p>another page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return h
}
export function closeProject(): void {
  open?.h.restore()
  open?.unboot()
  open = null
}
export const press = (name: string | RegExp): boolean => fireEvent.click(screen.getByRole('button', { name }))
/** What was written to the server, in order. */
export const writes = (h: Harness): string[] => h.calls().filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url} ${JSON.stringify(c.body)}`)
