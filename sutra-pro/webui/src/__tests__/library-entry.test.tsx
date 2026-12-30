import { screen, within } from '@testing-library/react'
import { libraryRoute } from '../lib/routes'
import { entryOf, libraryEntry } from '../screens/library/libraryParams'
import { libraryPage, wireSkill, wireSkillDetail, wireTemplate, wireTemplateDetail } from '../test/fixtures/library'
import { listed, mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** A step's story links each library entry it used to `/library?entry=<name>@<version>&tab=templates` (the routes.ts builder). The entry opens beside the
 *  list, also when the list's page does not hold it. */

afterEach(teardownLibrary)

describe('the address is what the step\'s link builds', () => {
  it('libraryRoute: every tab, with and without an entry, keys in alphabetical order, values encoded', () => {
    expect(libraryRoute()).toBe('/library')
    expect(libraryRoute({ tab: 'templates' })).toBe('/library?tab=templates')
    expect(libraryRoute({ tab: 'skills' })).toBe('/library?tab=skills')
    expect(libraryRoute({ tab: 'artifacts' })).toBe('/library?tab=artifacts')
    expect(libraryRoute({ tab: 'templates', entry: 'prd-problem@2' })).toBe('/library?entry=prd-problem%402&tab=templates')
    expect(libraryRoute({ tab: 'skills', entry: 'Payments rules' })).toBe('/library?entry=Payments%20rules&tab=skills')
    expect(libraryRoute({ entry: 'a/b&c' })).toBe('/library?entry=a%2Fb%26c')
    expect(libraryRoute({ tab: 'templates', entry: '' })).toBe('/library?tab=templates')
  })

  it('libraryEntry writes name@version and the address reads it back; an @ inside a name stays in the name', () => {
    expect(libraryEntry('prd-problem', '2')).toBe('prd-problem@2')
    expect(libraryEntry('prd-problem', 12)).toBe('prd-problem@12')
    expect(libraryEntry('prd-problem', '')).toBe('prd-problem')
    expect(libraryEntry('prd-problem', null)).toBe('prd-problem')
    expect(libraryEntry('prd-problem', 'generic')).toBe('prd-problem')
    expect(libraryEntry('a@b', '3')).toBe('a@b@3')
    const read = (qs: string) => entryOf(new URLSearchParams(qs))
    expect(read('entry=prd-problem%402')).toEqual({ name: 'prd-problem', version: 2 })
    expect(read('entry=prd-problem')).toEqual({ name: 'prd-problem', version: null })
    expect(read('entry=a%40b%403')).toEqual({ name: 'a@b', version: 3 })
    expect(read('entry=a%40b')).toEqual({ name: 'a@b', version: null })
    expect(read('entry=prd%40two')).toEqual({ name: 'prd@two', version: null })
    expect(read('entry=')).toBeNull()
    expect(read('entry=%20%20')).toBeNull()
    expect(read('tab=templates')).toBeNull()
  })
})

describe('the Library opens on the entry', () => {
  it('a template: that version of it beside the plain first page, its row marked', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('PRD problem', '2') }), {
      'GET /api/vault/library?kind=template&offset=0&limit=10': libraryPage('template', [wireTemplate(1), wireTemplate(2, { title: 'PRD problem', version: 3 })], 2, 0, 10, { all: 2 }),
      'GET /api/vault/template?entry=PRD%20problem%402': wireTemplateDetail({ name: 'PRD problem', version: 2 }),
    })
    const panel = await screen.findByRole('complementary', { name: 'Template' })
    expect(await within(panel).findByRole('combobox', { name: 'Version' })).toHaveValue('2')
    expect(await screen.findByRole('row', { selected: true })).toHaveTextContent('PRD problem')
    expect(listed(net, 'template')).toEqual(['offset=0&limit=10'])
    expect(where()).toBe('/library?entry=PRD%20problem%402&tab=templates')
  })

  it('a skill with a record, also when its row is on another page', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: 'read-a-list-9' }), { 'GET /api/vault/skill?name=read-a-list-9': wireSkillDetail({ title: 'read-a-list-9' }) })
    const panel = await screen.findByRole('complementary', { name: 'Skill' })
    expect(await within(panel).findByText('Where it comes from')).toBeInTheDocument()
    expect(within(panel).getByText('Read a list 9')).toBeInTheDocument()
    expect(screen.queryByRole('row', { selected: true })).toBeNull()
  })

  it('a skill of rules has no record: its rules are read from the list, wherever they stand in it', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: 'Payments' }), {
      'GET /api/vault/skill?name=Payments': () => new Response('{}', { status: 404 }),
      'GET /api/vault/library?kind=skill&q=Payments&offset=0&limit=10': libraryPage('skill', [wireSkill(8, 14, { title: 'Payments' })], 1, 0, 10),
    })
    const panel = await screen.findByRole('complementary', { name: 'Skill' })
    expect(await within(panel).findByText('Rule number 1')).toBeInTheDocument()
    expect(within(panel).getByText('2 more are not listed here.')).toBeInTheDocument()
  })

  it('one that the Library does not list says so', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: 'gone' }), { 'GET /api/vault/template?entry=gone': () => new Response('{}', { status: 404 }) })
    expect(await screen.findByText('The Library does not list it')).toBeInTheDocument()
  })
})
