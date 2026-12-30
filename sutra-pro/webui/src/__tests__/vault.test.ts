import { parseNote } from '../lib/wikilinks'

describe('parseNote', () => {
  it('parses text, wikilinks (with alias) and tags', () => {
    expect(parseNote('see [[money-movement]] and [[recon-check|the recon]] #q3')).toEqual([
      { type: 'text', value: 'see ' },
      { type: 'wikilink', target: 'money-movement', alias: 'money-movement' },
      { type: 'text', value: ' and ' },
      { type: 'wikilink', target: 'recon-check', alias: 'the recon' },
      { type: 'text', value: ' ' },
      { type: 'tag', value: '#q3' },
    ])
  })

  it('returns a single text token when there is no markup', () => {
    expect(parseNote('just words')).toEqual([{ type: 'text', value: 'just words' }])
  })
})
