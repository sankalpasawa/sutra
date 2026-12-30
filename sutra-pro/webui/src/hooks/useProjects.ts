import { fetchProjects } from '../api/live'
import type { Project } from '../api/types'
import { createFeed } from './feed'
import type { FeedState } from './feed'

const feed = createFeed<Project>({ read: fetchProjects, events: ['project.created', 'project.updated', 'node.updated', 'needs_you.changed'] })

/** The projects that the company planned, the newest first: one list for the sidebar and Start, read again when one of them moves, begins to wait for you
 *  or has its answer. A failed read leaves the list as it was, and never shows a sample project. */
export const useProjects = (): FeedState<Project> => feed.use()
