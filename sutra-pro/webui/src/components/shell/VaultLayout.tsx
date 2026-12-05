import type { ReactElement } from 'react'
import { Ribbon } from './Ribbon'
import { AnimatedOutlet } from '../../motion/AnimatedOutlet'

/** The Vault frame: compact Obsidian ribbon + the vault panes fill the rest. */
export function VaultLayout(): ReactElement {
  return (
    <div className="vault-app">
      <Ribbon />
      <AnimatedOutlet />
    </div>
  )
}
