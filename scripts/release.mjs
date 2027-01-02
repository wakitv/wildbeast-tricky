/* npm run release: builds and zips the game, ready to upload.
   itch: no ads. crazygames: for the Basic Launch, where ads are switched off, so no ad buttons either.
   crazygames-full: for the Full Launch, with their SDK and rewarded ads. */
import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

const out = path.resolve('release')
mkdirSync(out, { recursive: true })

for (const site of ['itch', 'crazygames', 'crazygames-full']) {
  const dir = path.join(out, site)
  const zip = path.join(out, `wildbeast-mountainboard-${site}.zip`)
  await build({ mode: site, logLevel: 'warn', build: { outDir: dir, emptyOutDir: true } })
  rmSync(zip, { force: true })
  /* index.html has to be at the top of the zip, not inside a folder */
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', dir, 'index.html', 'assets', 'licenses.txt'])
  else execFileSync('zip', ['-qr', zip, 'index.html', 'assets', 'licenses.txt'], { cwd: dir })
  rmSync(dir, { recursive: true })
  console.log(`${path.relative('.', zip)}  ${(statSync(zip).size / 1024).toFixed(0)} KB`)
}
