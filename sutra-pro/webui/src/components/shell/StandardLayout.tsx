import type { ReactElement } from 'react'
import { useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { SandboxPrompt } from '../sandbox/SandboxPrompt'
import { CliSetupGate } from '../setup/CliSetupGate'
import { AnimatedOutlet } from '../../motion/AnimatedOutlet'

/** The default app frame: the sidebar + animated main pane, and the one up-front question about the Windows sandbox (D571). A project and the Vault need
 *  the width, so there the sidebar starts as a strip of icons (the owner can still open it). */
export function StandardLayout(): ReactElement {
  const { pathname } = useLocation()
  return (
    <div className="app">
      <Sidebar compact={/^\/(team|project|vault)(\/|$)/.test(pathname)} />
      <main className="main">
        <AnimatedOutlet />
      </main>
      <SandboxPrompt />
      <CliSetupGate />
    </div>
  )
}
