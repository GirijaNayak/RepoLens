import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dirname, '..')
const distDir = resolve(rootDir, 'dist-extension')
const releaseDir = resolve(rootDir, 'release')
const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'))
const outZip = resolve(releaseDir, `repolens-extension-v${pkg.version}.zip`)

if (!existsSync(distDir)) {
  throw new Error('dist-extension/ does not exist. Run npm run build:ext first.')
}

mkdirSync(releaseDir, { recursive: true })
if (existsSync(outZip)) {
  rmSync(outZip, { force: true })
}

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Compress-Archive -Path '${distDir}\\*' -DestinationPath '${outZip}' -Force`
    ],
    { stdio: 'inherit' }
  )
} else {
  execFileSync('zip', ['-r', outZip, '.'], { cwd: distDir, stdio: 'inherit' })
}

console.log(`[pack:ext] Created ${outZip}`)
