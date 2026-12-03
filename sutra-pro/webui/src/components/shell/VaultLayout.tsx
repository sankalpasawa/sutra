import type { ReactElement } from 'react'
import { Outlet } from 'react-router-dom'
import { Ribbon } from './Ribbon'

/** The Vault frame: compact Obsidian ribbon + the vault panes fill the rest. */
export function VaultLayout(): ReactElement {
  return (
    <div className="vault-app">
      <Ribbon />
      <Outlet />
    </div>
  )
}
