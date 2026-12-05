// Types for check-bundle.mjs so src/__tests__/check-bundle.test.ts can import the scanner under `tsc --noEmit`.

export interface SampleHit {
  sentinel: string
  file: string
}

export function findSamples(dir: string, sentinels: string[]): SampleHit[]
