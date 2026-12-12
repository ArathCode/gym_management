import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import pngToIco from 'png-to-ico'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(__dirname, '..')
const sourcePng = path.resolve(desktopDir, '..', 'frontend', 'public', 'images', 'moicano-login-logo.png')
const buildDir = path.join(desktopDir, 'build')

if (!fs.existsSync(sourcePng)) {
  throw new Error(`Logo source not found: ${sourcePng}`)
}

const source = PNG.sync.read(fs.readFileSync(sourcePng))
const size = Math.max(source.width, source.height)
const square = new PNG({ width: size, height: size })
square.data.fill(0)

const offsetX = Math.floor((size - source.width) / 2)
const offsetY = Math.floor((size - source.height) / 2)
PNG.bitblt(source, square, 0, 0, source.width, source.height, offsetX, offsetY)

const squarePngPath = path.join(buildDir, 'icon.png')
fs.mkdirSync(buildDir, { recursive: true })
fs.writeFileSync(squarePngPath, PNG.sync.write(square))

const icoBuffer = await pngToIco(squarePngPath)
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer)

console.log(`[desktop] Generated square ${size}x${size} icon.png and multi-res icon.ico in desktop/build/`)
