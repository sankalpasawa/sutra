import {
  changedFiles,
  clock,
  handoffText,
  reasonWords,
  stopWords,
  textOf,
  toolWords,
  usedWords,
} from '../screens/project/projectText'
import { graphLayouts } from '../screens/project/projectGraph'
import type { NodeMessage, ProjectEdge, ProjectNode } from '../api/project'

describe('projectText — the owner’s words', () => {
  it('stopWords turns engine phrasing into the owner’s words', () => {
    expect(stopWords('Stopped: stopped by you', null)).toBe('You stopped it')
    expect(stopWords('waiting task x did not finish', null)).toBe('The step before it did not finish')
    expect(stopWords('the kill switch file was written', null)).toBe('The kill switch was used')
    expect(stopWords('', null)).toBe('')
  })

  it('toolWords reads a tool-use reason into a plain line', () => {
    expect(toolWords('run, 7 times')).toContain('ran commands')
    expect(toolWords('read report.md, 1 times')).toBe('A step read a project file, once')
    expect(toolWords('edit src/app.ts, 2 times')).toBe('A step wrote src/app.ts, 2 times')
  })

  it('reasonWords hides noise and maps gate/verdict rows', () => {
    expect(reasonWords({ seq: 1, at: '', action: 'node.spawned', reason: 'whatever' }, null)).toBe('')
    expect(reasonWords({ seq: 2, at: '', action: 'verdict.received', reason: 'changes' }, null)).toBe('asks for changes')
    expect(reasonWords({ seq: 3, at: '', action: 'gate.decided', reason: 'decided_by owner' }, null)).toBe('you answered')
  })

  it('handoffText names the files a step made, never the plumbing', () => {
    const body = { node_id: 'n1', status: 'done', files: [{ path: 'digest/reader.py' }, { path: 'events.jsonl' }], changes: ['digest/reader.py'] }
    const out = handoffText(body)
    expect(out).toContain('handed in its work')
    expect(out).toContain('digest/reader.py')
    expect(out).not.toContain('events.jsonl')
    expect(out).toContain('changed 1 file')
  })

  it('textOf drops the engine’s own wording', () => {
    expect(textOf('The rubric says the atoms must pass')).toBe('')
    expect(textOf({ summary: 'Trim the digest to five lines.' })).toBe('Trim the digest to five lines.')
  })

  it('usedWords gives calls / minutes / about $ (never $0.00 for an unpriced step)', () => {
    expect(usedWords({ calls: 6, minutes: 3.4, usd: 0.82 })).toBe('Used: 6 calls, 3.4 minutes, about $0.82')
    expect(usedWords({ calls: 2, minutes: 0.5, usd: null })).toBe('Used: 2 calls, under a minute, no price yet')
    expect(usedWords({ calls: 0 })).toBe('')
  })

  it('clock formats an ISO time, blank otherwise', () => {
    expect(clock('2026-11-02T09:05:00Z')).toMatch(/^\d{2}:\d{2}$/)
    expect(clock('not a time')).toBe('')
  })

  it('changedFiles unions the folder changes across hand-offs', () => {
    const messages: NodeMessage[] = [
      { seq: 1, body: { node_id: 'n1', changes: ['a.py', 'b.py'] } },
      { seq: 2, body: { node_id: 'n2', changes: ['b.py', 'c.py'] } },
    ]
    expect(changedFiles(messages)).toEqual(['a.py', 'b.py', 'c.py'])
  })
})

describe('projectGraph', () => {
  const nodes: ProjectNode[] = [
    { id: 'p', project_id: 'prj', role: 'planner', state: 'done' },
    { id: 'a', project_id: 'prj', role: 'worker', title: 'Read', state: 'done' },
    { id: 'b', project_id: 'prj', role: 'worker', title: 'Build', state: 'running' },
  ]
  const edges: ProjectEdge[] = [{ from: 'a', to: 'b', kind: 'depends_on' }]

  it('drops the planner and lays steps out in depth columns, with an edge line', () => {
    const g = graphLayouts(nodes, edges, {})
    expect(g).not.toBeNull()
    expect(g!.count).toBe(2)
    expect(g!.horizontal.boxes.map((x) => x.id)).toEqual(['a', 'b'])
    // b sits one column past a
    const a = g!.horizontal.boxes.find((x) => x.id === 'a')!
    const b = g!.horizontal.boxes.find((x) => x.id === 'b')!
    expect(b.x).toBeGreaterThan(a.x)
    expect(g!.horizontal.lines).toHaveLength(1)
  })

  it('marks a step waiting on the owner', () => {
    const g = graphLayouts(nodes, edges, { b: true })
    expect(g!.horizontal.boxes.find((x) => x.id === 'b')!.stateLabel).toBe('Waiting for your answer')
  })

  it('returns null when there are no steps', () => {
    expect(graphLayouts([{ id: 'p', project_id: 'prj', role: 'planner', state: 'done' }], [], {})).toBeNull()
  })
})
