/** Build-time sample scan: fails (exit 1) when a string from scripts/sample-sentinels.json is found in the built bundle (dist/).
 *
 *  The sentinels are taken from the mock and sample data the mock-elimination work deleted; if one ships, sample data has leaked into the
 *  served app. It runs after `vite build` (`npm run build`). A sentinel is looked for as written and with every non-ASCII character
 *  written as a \uXXXX escape (a minifier may emit either form).
 *
 *  Usage: node scripts/check-bundle.mjs [distDir] [sentinelsFile]   (defaults: ./dist and scripts/sample-sentinels.json) */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SCANNED = /\.(js|mjs|css|html)$/

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? walk(p) : [p]
  })
}

const escaped = (s) => s.replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

/** [{ sentinel, file }] for every sentinel found in a file under `dir`. */
export function findSamples(dir, sentinels) {
  const hits = []
  for (const file of walk(dir).filter((f) => SCANNED.test(f))) {
    const text = fs.readFileSync(file, 'utf8')
    for (const sentinel of sentinels) {
      if (text.includes(sentinel) || text.includes(escaped(sentinel))) hits.push({ sentinel, file: path.relative(dir, file) })
    }
  }
  return hits
}

function main() {
  const dist = path.resolve(process.argv[2] ?? path.join(here, '..', 'dist'))
  const file = path.resolve(process.argv[3] ?? path.join(here, 'sample-sentinels.json'))
  const { sentinels } = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Array.isArray(sentinels) || sentinels.length < 20) {
    console.error(`check-bundle: ${file} must list at least 20 sentinels (a scan with none proves nothing)`)
    process.exit(1)
  }
  if (!fs.existsSync(dist)) {
    console.error(`check-bundle: ${dist} does not exist; run vite build first`)
    process.exit(1)
  }
  const scanned = walk(dist).filter((f) => SCANNED.test(f)).length
  if (scanned === 0) {
    console.error(`check-bundle: nothing to scan in ${dist}`)
    process.exit(1)
  }
  const hits = findSamples(dist, sentinels)
  if (hits.length > 0) {
    console.error('check-bundle: sample data is in the bundle (the served app must read the network only):')
    for (const h of hits) console.error(`  "${h.sentinel}"  in  dist/${h.file}`)
    process.exit(1)
  }
  console.log(`check-bundle: ${sentinels.length} sample strings, ${scanned} bundle files, none found`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
