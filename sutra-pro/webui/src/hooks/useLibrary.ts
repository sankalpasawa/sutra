import { useEffect, useState } from 'react'
import type { Skill, Template } from '../api/types'
import { LIVE } from '../api/config'
import { getLibrary } from '../data/source'
import { mockSkills, mockTemplates } from '../data/mock'

export interface LibraryState {
  status: 'loading' | 'ready' | 'error'
  templates: Template[]
  skills: Skill[]
}

/** The Library's templates + skills. Served app: the vault's real library — loading,
 *  then ready, or error with nothing shown (never sample cards). Vite dev / tests:
 *  the mock, synchronously. */
export function useLibrary(): LibraryState {
  const [state, setState] = useState<LibraryState>(() =>
    LIVE ? { status: 'loading', templates: [], skills: [] } : { status: 'ready', templates: mockTemplates, skills: mockSkills },
  )
  useEffect(() => {
    if (!LIVE) return
    let alive = true
    getLibrary()
      .then((lib) => {
        if (alive) setState({ status: 'ready', ...lib })
      })
      .catch(() => {
        if (alive) setState({ status: 'error', templates: [], skills: [] })
      })
    return () => {
      alive = false
    }
  }, [])
  return state
}
