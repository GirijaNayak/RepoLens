import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const rootDir = resolve(import.meta.dirname, '..')
const distDir = resolve(rootDir, 'dist-extension')
const iconsSrcDir = resolve(rootDir, 'public-extension', 'icons')
const iconsDestDir = resolve(distDir, 'icons')
const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'))

console.log('[build:ext] Cleaning dist-extension/...')
rmSync(distDir, { recursive: true, force: true })
mkdirSync(distDir, { recursive: true })

console.log('[build:ext] Building sidepanel.html and viewer.html...')
await build({
  configFile: resolve(rootDir, 'vite.extension.config.ts')
})

console.log('[build:ext] Building self-contained MV3 background.js...')
await build({
  configFile: false,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    target: 'es2022',
    minify: true,
    lib: {
      entry: resolve(rootDir, 'src/extension/background.ts'),
      formats: ['es'],
      fileName: () => 'background.js'
    },
    rolldownOptions: {
      output: {
        codeSplitting: false
      }
    }
  }
})

console.log('[build:ext] Copying icons...')
mkdirSync(iconsDestDir, { recursive: true })
cpSync(iconsSrcDir, iconsDestDir, { recursive: true })

console.log(`[build:ext] Writing manifest.json (version ${pkg.version})...`)
const manifest = JSON.parse(
  readFileSync(resolve(rootDir, 'src/extension/manifest.json'), 'utf8')
)
manifest.version = pkg.version
writeFileSync(resolve(distDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log('[build:ext] Done!')
