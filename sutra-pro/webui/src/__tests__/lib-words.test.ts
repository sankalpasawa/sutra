import { expect, it } from 'vitest'
import { fileSize, listed, sentence, several } from '../lib/words'

it('a number with its noun, grouped the same on every computer', () => {
  expect([several(0, 'file'), several(1, 'file'), several(1200, 'file'), several(2, 'answer without words', 'answers without words')]).toEqual(['0 files', '1 file', '1,200 files', '2 answers without words'])
})
it('names one after the other', () => {
  expect([[], ['Words'], ['Words', 'Look'], ['Words', 'Look', 'Pages']].map(listed)).toEqual(['', 'Words', 'Words and Look', 'Words, Look and Pages'])
})
it('a sentence ends once', () => {
  expect(['', 'It works', 'Really?', 'and so on…'].map(sentence)).toEqual(['', 'It works.', 'Really?', 'and so on…'])
})
it('the size of a file: whole KB, from a MB on one decimal while it is small, and never 1024 of a unit', () => {
  expect([0, 1, 1023, 1024, 8100, 1024 * 1024 - 1, 1_468_006, 6 * 1024 * 1024, 214 * 1024 ** 3].map(fileSize)).toEqual(['0 bytes', '1 byte', '1,023 bytes', '1 KB', '8 KB', '1 MB', '1.4 MB', '6 MB', '214 GB'])
  expect([null, Number.NaN, -1, Number.POSITIVE_INFINITY].map(fileSize)).toEqual(Array(4).fill('unknown'))
})
