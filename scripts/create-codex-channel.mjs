import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { codexChannelFiles } from '../src/codex-channel.ts'

const [destination, bossFile] = process.argv.slice(2)
if (!bossFile || process.argv.length !== 4) throw Error('Expected new directory and boss JSON file')
const files = codexChannelFiles(JSON.parse(readFileSync(bossFile, 'utf8').replace(/^\uFEFF/, '')))
files['AGENTS.md'] = readFileSync(new URL('../docs/codex-channel/folder/AGENTS.md', import.meta.url), 'utf8')
mkdirSync(destination, { mode: 0o700 })
for (const [name, content] of Object.entries(files)) {
  const path = join(destination, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content, { flag: 'wx' })
}
