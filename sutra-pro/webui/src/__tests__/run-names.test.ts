import { runName, runNames } from '../lib/runNames'

const NOW = new Date('2026-05-20T18:00:00')
const REQUEST = 'Build a page for the bakery that shows what is fresh today and what is left over. It has a menu, too.\nAnd a map.'

describe('the name of a run', () => {
  it('is the first sentence of the request, whole', () => {
    expect(runName('Build a page for the bakery that shows what is fresh today', REQUEST)).toBe('Build a page for the bakery that shows what is fresh today and what is left over')
    expect(runName('A page, e.g.', 'A page, e.g. for a bakery. Then a menu.')).toBe('A page, e.g. for a bakery')
    expect(runName('# The bakery', '# The bakery\nWe want a page.')).toBe('The bakery')
  })
  it('is cut at a word, with dots, when the sentence is very long', () => {
    const name = runName('word word', 'word '.repeat(80))
    expect(name).toMatch(/word…$/)
    expect(name.length).toBeLessThanOrEqual(141)
  })
  it('is the name that somebody chose, and the title when the request is not known', () => {
    expect(runName('The spring menu', REQUEST)).toBe('The spring menu')
    expect(runName('The spring menu', null)).toBe('The spring menu')
  })
})

describe('runs beside each other', () => {
  it('have their clock time only when they share their name and their day', () => {
    const at = (day: string, time: string): string => `2026-05-${day}T${time}:00`
    const names = runNames(
      [
        { id: 'a', title: 'The menu', at: at('12', '09:05') },
        { id: 'b', title: 'The menu', at: at('12', '21:59') },
        { id: 'c', title: 'The menu', at: at('13', '10:00') },
        { id: 'd', title: 'The rules', at: at('12', '10:00') },
        { id: 'e', title: 'The rules', at: at('19', '10:00') },
        { id: 'f', title: 'The rules', at: at('19', '11:30') },
      ],
      NOW,
    )
    expect([...names.values()].map((n) => n.when)).toEqual(['12 May, 09:05', '12 May, 21:59', '13 May', '12 May', 'yesterday, 10:00', 'yesterday, 11:30'])
  })
})
