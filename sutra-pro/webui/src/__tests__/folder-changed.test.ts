import { describe, expect, it } from 'vitest'
import { mapTeamState } from '../api/teamRun'
import { folderChangedNote } from '../screens/team/TeamHeader'

// D744 (R-95): run orchard-drift saved its game to the project folder, a chat with the model then changed three of its files there, and
// "Open the site" still showed the team's version with no word that the folder's copy differs.
describe('files changed in the project folder since the run saved them', () => {
  it('reads folder_changed, and none when the state has none', () => {
    const c = { folder: '/Users/o/Documents/Sutra Pro/Orchard Drift', files: ['game.js', 'index.html'] }
    expect(mapTeamState({ folder_changed: c }).folderChanged).toEqual(c)
    expect(mapTeamState({}).folderChanged).toBeNull()
    expect(mapTeamState({ folder_changed: { folder: 'x', files: [] } }).folderChanged).toBeNull()
  })

  it('names the files and where the changed copy is', () => {
    const note = folderChangedNote({ folder: '/p/Orchard Drift', files: ['game.js', 'index.html', 'style.css'] })
    expect(note).toBe(
      "Changed in the project folder since the team's version: game.js, index.html, style.css. Open the site shows the team's version; the changed copy is in /p/Orchard Drift.",
    )
    expect(folderChangedNote({ folder: '/p', files: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })).toContain('a, b, c, d, e and 2 more.')
  })
})
