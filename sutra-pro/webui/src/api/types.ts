/** Shapes the UI reads from the backend. Session ids are opaque strings over
 *  HTTP (architecture doc). These mirror the concept deck; exact API payloads
 *  are reconciled in the backend-wiring chunk. */

/** Maps to the sidebar status dot: running=green, attention=amber, idle=grey. */
export type ProjectStatus = 'running' | 'attention' | 'idle'

export interface Project {
  /** Opaque id from the backend. */
  id: string
  name: string
  status: ProjectStatus
  /** Optional user section this project is filed under. */
  sectionId?: string
}

export interface Section {
  id: string
  name: string
}

export interface NavCounts {
  /** Items waiting in "Needs you" (a.k.a. Attention). */
  needsYou: number
}
