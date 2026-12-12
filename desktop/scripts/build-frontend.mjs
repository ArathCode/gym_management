import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.resolve(__dirname, '..', '..', 'frontend')
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'

console.log('[desktop] Building frontend for desktop mode (base=/)...')
execFileSync(npmBin, ['run', 'build:desktop'], {
  cwd: frontendDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})
