#!/usr/bin/env node
// `npm run test:layout`: the fixture-mode audit, split into shards that run side by side (see shards.mjs for why and what a split changes).
//
//   node scripts/layout/run-parallel.mjs --state=full,empty      every route x width x theme, both states, one child process per state x theme
//   LAYOUT_JOBS=2 ...                                             how many shards run at once (default: one per CPU, at most one per shard)
//   LAYOUT_BASE=... or --live                                     live mode is not split: it is handed to run.mjs unchanged
//
// Every other LAYOUT_* variable (LAYOUT_ROUTES, LAYOUT_WIDTHS, LAYOUT_REQUIRE, LAYOUT_FAIL_ON_WARNING, ...) reaches the shards as it is. Each shard writes
// its report to <LAYOUT_OUT or webui/.layout>/<state>-<theme>/report.json (CI keeps the folder when the audit fails). Exit: 0 pass, 1 findings, 2 harness error.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from './config.mjs'
import { combinedExit, concurrency, shardLabel, shardPlan } from './shards.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const webui = resolve(here, '..', '..')
const runner = join(here, 'run.mjs')
const list = (v, fallback) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : fallback)

async function main() {
  const args = process.argv.slice(2)
  const live = args.includes('--live') || (process.env.LAYOUT_BASE ?? '') !== ''
  if (live) return spawnSync(process.execPath, [runner, ...args], { stdio: 'inherit', env: process.env }).status ?? 2

  const stateArg = args.find((a) => a.startsWith('--state='))?.slice('--state='.length)
  const states = list(stateArg ?? process.env.LAYOUT_STATE, ['full'])
  const themes = list(process.env.LAYOUT_THEMES, config.themes)
  const baselineFile = process.env.LAYOUT_BASELINE ? resolve(process.env.LAYOUT_BASELINE) : join(here, 'baseline.json')
  const baselineEntries = JSON.parse(readFileSync(baselineFile, 'utf8')).length
  const plan = shardPlan({ states, themes, baselineEntries })
  const jobs = concurrency({ shards: plan.length, cpus: cpus().length, asked: Number(process.env.LAYOUT_JOBS) })
  const out = process.env.LAYOUT_OUT ? resolve(process.env.LAYOUT_OUT) : join(webui, '.layout')
  console.log(`layout audit: ${plan.length} shard(s) (${plan.map(shardLabel).join(', ')}), ${jobs} at a time`)

  const startedAt = Date.now()
  const results = new Array(plan.length)
  let next = 0
  const runShard = (i) =>
    new Promise((ok) => {
      const shard = plan[i]
      const env = {
        ...process.env,
        LAYOUT_STATE: shard.states.join(','),
        LAYOUT_THEMES: shard.themes.join(','),
        LAYOUT_OUT: plan.length > 1 ? join(out, `${shard.states.join('+')}-${shard.themes.join('+')}`) : out,
      }
      const child = spawn(process.execPath, [runner, `--state=${shard.states.join(',')}`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
      let text = ''
      child.stdout.on('data', (d) => (text += d))
      child.stderr.on('data', (d) => (text += d))
      child.on('error', (e) => ok({ code: 2, text: `${text}\n${e.message}` }))
      child.on('exit', (code) => ok({ code, text }))
    })
  const worker = async () => {
    while (next < plan.length) {
      const i = next++
      results[i] = await runShard(i)
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker))

  // a shard that passed says its one summary line; one that did not shows everything it printed
  for (let i = 0; i < plan.length; i++) {
    const { code, text } = results[i]
    const lines = text.trimEnd().split('\n')
    console.log(`\n== shard ${shardLabel(plan[i])}: exit ${code}`)
    console.log(code === 0 ? lines.filter((l) => /^layout audit:/.test(l)).slice(-2).join('\n') : text.trimEnd())
  }
  const code = combinedExit(results.map((r) => r.code))
  console.log(`\nlayout audit: ${plan.length} shard(s) in ${((Date.now() - startedAt) / 1000).toFixed(1)}s, exit ${code}`)
  return code
}

process.exitCode = await main()
