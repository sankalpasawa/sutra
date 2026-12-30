import type { ReactElement } from 'react'
import { isArchivedOnItsOwn, sectionOfTeam } from '../../api/sections'
import { IconButton } from '../../components/ui/Button'
import { Menu } from '../../components/ui/Menu'
import type { MenuEntry } from '../../components/ui/Menu'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import { knowsRoute, rawRoute } from '../../lib/routes'
import type { Editing } from './TeamPanel'
import type { OrgTeam } from './teams'

/** The "…" of a team: its name, its purpose, its place, the archive, and the ways to its work and its words. */
export function TeamMenu({ team, onEdit }: { team: OrgTeam; onEdit: (what: Editing) => void }): ReactElement {
  const { doc, status } = useSectionsStore(), at = sectionOfTeam(doc, team.id), away = isArchivedOnItsOwn(doc, team.id)
  const unread = status === 'ready' ? undefined : 'Your sections could not be read'
  const move = (id: string | null, name: string): void => void sectionsStore.move(team.id, id, id ? `${team.name} is in ${name}.` : `${team.name} is in no section.`)
  const items: MenuEntry[] = [
    { label: 'Rename', icon: 'pen', onPick: () => onEdit('name') },
    { label: 'Change what it is for', icon: 'note', onPick: () => onEdit('purpose') },
    { label: 'Move to a section', icon: 'folder', off: unread, itemsLabel: 'Move to a section', items: [...doc.sections.map((s) => ({ label: s.name, on: at === s.id, onPick: () => move(s.id, s.name) })), { label: 'No section', on: at === null, onPick: () => move(null, '') }] },
    '-',
    { label: 'What the team knows', sub: 'Your files, rules and what it remembers', icon: 'library', to: knowsRoute(team.id) },
    { label: 'Its work', icon: 'work', to: '/work' },
    { label: 'Raw chat', sub: 'Every word that was said', icon: 'code', to: rawRoute({ team: team.id }) },
    '-',
    away
      ? { label: 'Bring back from the archive', icon: 'archive', off: unread, onPick: () => void sectionsStore.unarchiveTeam(team.id, `${team.name} is back.`) }
      : { label: 'Archive', icon: 'archive', off: unread ?? (team.state === 'live' ? 'It is at work. Stop it first.' : undefined), onPick: () => void sectionsStore.archiveTeam(team.id, `${team.name} is in the archive.`) },
  ]
  return <Menu label={`${team.name} options`} width={280} items={items} trigger={(p) => <IconButton icon="more" label={`More for ${team.name}`} {...p} />} />
}
