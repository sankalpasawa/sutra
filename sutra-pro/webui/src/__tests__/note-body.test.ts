import { prepareNoteBody } from '../lib/noteBody'

describe('prepareNoteBody', () => {
  it('takes the first non-heading line as the lede and removes it from the body once', () => {
    const r = prepareNoteBody('# Report\n\nBrief: make it\n\n## Steps\n\nBrief: make it\n', 'Other title')
    expect(r.lede).toBe('Brief: make it')
    expect(r.body).toBe('# Report\n\n## Steps\n\nBrief: make it')
  })

  it('drops a leading heading equal to the title, ignoring case and spacing', () => {
    const r = prepareNoteBody('#  J2   Run report \n\nThe lede.\n\nMore text.', 'j2 run report')
    expect(r.lede).toBe('The lede.')
    expect(r.body).toBe('More text.')
  })

  it('keeps a leading heading that is not the title', () => {
    const r = prepareNoteBody('# Something else\n\nThe lede.\n\nMore.', 'Title')
    expect(r.body).toBe('# Something else\n\nMore.')
  })

  it('survives empty content and a title-only note', () => {
    expect(prepareNoteBody('', 'T')).toEqual({ lede: '', body: '' })
    expect(prepareNoteBody('# T', 't')).toEqual({ lede: '', body: '' })
  })
})
