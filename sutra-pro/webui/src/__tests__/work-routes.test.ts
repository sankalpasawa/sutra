/** Where a Work row opens: a task opens ITS TEAM's page, a project its plan page, both built by lib/routes.ts. The server's `link`
 *  (`/d/<team>/`, `/p/<id>`) is the old server-rendered UI and is never read. */
import { mapWorkItem, mapWorkItems } from '../api/work'

const base = { title: 'T', status: 'done', status_word: 'Done', team: 'Web design', created_at: '2026-12-01T09:00:00Z', ended_at: null, tags: [] }

describe('the route of a Work row', () => {
  it('a task opens its team: /team/<dept>', () => {
    const item = mapWorkItem({ ...base, kind: 'task', id: 'tsk_0123456789ab', dept: 'web-design', link: '/d/web-design/' })
    expect(item?.route).toBe('/team/web-design')
    expect(item?.dept).toBe('web-design')
    expect(item?.team).toBe('Web design') // the name shown beside it
  })

  it('a project opens its plan: /project/<id>', () => {
    const item = mapWorkItem({ ...base, kind: 'project', id: 'prj_0123456789ab', team: '', link: '/p/prj_0123456789ab' })
    expect(item?.route).toBe('/project/prj_0123456789ab')
    expect(item?.dept).toBe('')
  })

  it("never follows the server's link, whatever it says", () => {
    const task = mapWorkItem({ ...base, kind: 'task', id: 'tsk_0123456789ab', dept: 'sales', link: '/console' })
    const plan = mapWorkItem({ ...base, kind: 'project', id: 'prj_0123456789ab', link: '/d/anything/' })
    expect(task?.route).toBe('/team/sales')
    expect(plan?.route).toBe('/project/prj_0123456789ab')
    for (const item of mapWorkItems([task, plan].map((i) => ({ ...base, kind: i?.kind, id: i?.id, dept: i?.dept, link: '/d/x/' })))) {
      expect(item.route).not.toMatch(/\/d\/|\/console|\/p\//)
    }
  })

  it('a task whose team is missing or is not a team id has no page', () => {
    for (const dept of [undefined, '', 'Web design', '../x', 'a/b', 'prj_0123456789ab', 7]) {
      expect(mapWorkItem({ ...base, kind: 'task', id: 'tsk_0123456789ab', dept })?.route).toBeNull()
    }
  })

  it('a team id is encoded, not trusted: only the id shape reaches the route', () => {
    expect(mapWorkItem({ ...base, kind: 'task', id: 'tsk_0123456789ab', dept: 'ops-2' })?.route).toBe('/team/ops-2')
  })
})
