import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(__dirname, '..')
const repoRoot = path.resolve(desktopDir, '..')
const backendSrc = path.join(repoRoot, 'backend')
const frontendDist = path.join(repoRoot, 'frontend', 'dist')
const stageBackend = path.join(desktopDir, 'stage', 'backend')

const excludedTopLevel = new Set([
  'vendor',
  'node_modules',
  'tests',
  '.env',
  '.git',
  'phpunit.xml',
  'package.json',
  'package-lock.json',
  'vite.config.js',
  'AGENTS.md',
  'CLAUDE.md',
  'README.md',
])

function runNodeScript(scriptName) {
  execFileSync(process.execPath, [path.join(__dirname, scriptName)], {
    cwd: desktopDir,
    stdio: 'inherit',
  })
}

function copyDirFiltered(src, dest, isRoot = false) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (isRoot && excludedTopLevel.has(entry.name)) continue
    if (entry.name === '.DS_Store') continue

    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    const relative = path.relative(backendSrc, srcPath).replace(/\\/g, '/')

    if (relative === 'database/database.sqlite' || relative === 'database/test_data.mysql.sql') continue
    if (relative.startsWith('storage/logs/') && entry.name !== '.gitignore') continue
    if (relative.startsWith('storage/framework/sessions/') && entry.name !== '.gitignore') continue
    if (relative.startsWith('storage/framework/views/') && entry.name !== '.gitignore') continue
    if (relative.startsWith('storage/framework/cache/data/') && entry.name !== '.gitignore') continue
    if (relative.startsWith('bootstrap/cache/') && entry.name.endsWith('.php')) continue

    if (entry.isDirectory()) {
      copyDirFiltered(srcPath, destPath, false)
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

runNodeScript('build-frontend.mjs')
runNodeScript('generate-icon.mjs')

console.log('[desktop] Staging clean Laravel backend into desktop/stage/backend...')
fs.rmSync(stageBackend, { recursive: true, force: true })
copyDirFiltered(backendSrc, stageBackend, true)

const composerBin = process.platform === 'win32' ? 'composer.bat' : 'composer'
console.log('[desktop] Installing production Composer dependencies (--no-dev)...')
execFileSync(
  composerBin,
  ['install', '--no-dev', '--prefer-dist', '--optimize-autoloader', '--no-interaction', '--no-scripts'],
  {
    cwd: stageBackend,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
)

// Clean any compiled cache files that might contain build-machine absolute paths.
const bootstrapCache = path.join(stageBackend, 'bootstrap', 'cache')
if (fs.existsSync(bootstrapCache)) {
  for (const file of fs.readdirSync(bootstrapCache)) {
    if (file.endsWith('.php')) {
      fs.rmSync(path.join(bootstrapCache, file), { force: true })
    }
  }
}

console.log('[desktop] Copying compiled React SPA into desktop/stage/backend/public...')
fs.cpSync(frontendDist, path.join(stageBackend, 'public'), { recursive: true, force: true })

console.log('[desktop] Bundle ready in desktop/stage/backend')
