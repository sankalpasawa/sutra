import { describe, expect, it } from 'vitest'
import { money, moneyCell, moneyLimit, tokens, tokenWords } from '../lib/money'

describe('money', () => {
  it('a cost has two decimals and a comma from a thousand on, and less than a cent is said in words', () => {
    expect([0, 0.004, 0.0099, 0.01, 0.312, 30, 1234.5].map(money)).toEqual(['$0.00', 'less than one cent', 'less than one cent', '$0.01', '$0.31', '$30.00', '$1,234.50'])
  })
  it('in a column a cost under a cent is a number too', () => {
    expect([0, 0.004, 30, 1234.5].map(moneyCell)).toEqual(['$0.00', '<$0.01', '$30.00', '$1,234.50'])
  })
  it('a budget or a limit has decimals only when it needs them', () => {
    expect([0, 30, 1200, 12.5, 15.004].map(moneyLimit)).toEqual(['$0', '$30', '$1,200', '$12.50', '$15'])
  })
})

describe('tokens', () => {
  it('a figure that rounds up to the next unit is written in that unit', () => {
    expect([0, 999, 1000, 41_200, 999_499, 999_500, 1_800_000].map(tokens)).toEqual(['0', '999', '1k', '41k', '999k', '1.0M', '1.8M'])
  })
  it('in a sentence the unit is a word', () => {
    expect([null, 812, 640_000, 999_600, 38_240_000].map(tokenWords)).toEqual(['not known', '812 tokens', '640 thousand tokens', '1 million tokens', '38.2 million tokens'])
  })
})
