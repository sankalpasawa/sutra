import type { ReactElement } from 'react'
import { useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { SandboxPrompt } from '../sandbox/SandboxPrompt'
import { CliSetupGate } from '../setup/CliSetupGate'
import { AnimatedOutlet } from '../../motion/AnimatedOutlet'

/** The default app frame: the sidebar + animated main pane, and the one up-front question about the Windows sandbox (D571). The Vault is a wide, two-pane page, so there the sidebar starts as
 *  the 68px icon rail (the owner can still open it). */
export function StandardLayout(): ReactElement {
  const { pathname } = useLocation()
  return (
    <div className="app">
      <Sidebar compact={pathname.startsWith('/vault')} />
      <main className="main">
        <AnimatedOutlet />
      </main>
      <SandboxPrompt />
      <CliSetupGate />
    </div>
  )
}
