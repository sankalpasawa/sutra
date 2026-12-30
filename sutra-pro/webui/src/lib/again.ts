/** The words of an error with a "Try again" of its own behind them: without the same words at their end. */
export const beforeAgain = (words: string): string => words.replace(/\s*Try again\.$/, '')
