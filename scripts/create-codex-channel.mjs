import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { codexChannelFiles } from '../src/codex-channel.ts'

const [destination, bossFile] = process.argv.slice(2)
let message = '用法：node scripts/create-codex-channel.mjs 新目錄 boss.json'
try {
  if (!bossFile || process.argv.length !== 4) throw Error()
  message = '無法讀取名稱檔，請確認檔案位置與讀取權限。'
  const bytes = readFileSync(bossFile)
  message = '名稱檔須為 UTF-8 編碼的 JSON 字串。'
  const boss = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  message = '名稱無效，請檢查空白、控制字元、長度及 Unicode 字元。'
  const files = codexChannelFiles(boss)
  message = '無法讀取 AGENTS.md，請確認範本完整。'
  files['AGENTS.md'] = readFileSync(new URL('../docs/codex-channel/folder/AGENTS.md', import.meta.url), 'utf8')
  message = '無法建立新目錄，請確認父目錄已存在、路徑正確且有寫入權限。'
  mkdirSync(destination, { mode: 0o700 })
  message = '寫入失敗，請勿使用未完成的目錄。'
  for (const [name, content] of Object.entries(files)) {
    const path = join(destination, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, { flag: 'wx' })
  }
} catch (error) {
  console.error(error.code === 'EEXIST' ? '目標已存在，請指定新的目錄。' : message)
  process.exitCode = 1
}
