export interface Shard {
  states: string[]
  themes: string[]
}
export function shardPlan(o: { states: string[]; themes: string[]; baselineEntries?: number }): Shard[]
export function concurrency(o: { shards: number; cpus: number; asked?: number }): number
export function combinedExit(codes: Array<number | null>): 0 | 1 | 2
export function shardLabel(s: Shard): string
