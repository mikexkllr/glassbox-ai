// Puts a small, universal (arm64 + x64) git into build/mas-git for the Mac App Store build.
//   node scripts/fetch-mas-git.mjs
//
// Why: the App Store build runs in the App Sandbox, where /usr/bin/git (Apple's xcrun shim)
// refuses to run ("cannot be used within an App Sandbox"). So that build carries its own git.
//
// Source: GitHub Desktop's dugite-native builds, pinned by version and sha256. We keep only what
// Glassbox calls — the git binary (every command it uses is a builtin) and the http(s) remote
// helpers for `git fetch` — instead of the full 150 MB distribution with its credential manager.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = 'v2.56.1-1'
const BUILDS = {
  arm64: {
    name: 'dugite-native-v2.56.1-43cd244-macOS-arm64.tar.gz',
    sha256: '50d3cc0c2370304a137f52083912607b458fd05b2e1fed323379a8d264b5582a'
  },
  x64: {
    name: 'dugite-native-v2.56.1-43cd244-macOS-x64.tar.gz',
    sha256: '4522e2bdcc52c8f205f5fe561d337a24fa0a16d190ac47eb85fcc09a5fdb9da4'
  }
}
// Relative to the distribution root. Everything else is left out.
const BINARIES = ['libexec/git-core/git', 'libexec/git-core/git-remote-http']

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'build', 'mas-git')
const stamp = join(out, '.version')

if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === VERSION) {
  console.log(`mas-git: ${VERSION} already in build/mas-git`)
  process.exit(0)
}

const work = fs.mkdtempSync(join(tmpdir(), 'glassbox-mas-git-'))
try {
  const trees = {}
  for (const [arch, { name, sha256 }] of Object.entries(BUILDS)) {
    const url = `https://github.com/desktop/dugite-native/releases/download/${VERSION}/${name}`
    console.log(`mas-git: downloading ${arch}…`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    const got = createHash('sha256').update(bytes).digest('hex')
    if (got !== sha256) throw new Error(`${name}: sha256 ${got}, expected ${sha256}`)
    const tarball = join(work, name)
    fs.writeFileSync(tarball, bytes)
    const dir = join(work, arch)
    fs.mkdirSync(dir)
    execFileSync('tar', ['-xzf', tarball, '-C', dir, ...BINARIES, 'etc/gitconfig'])
    trees[arch] = dir
  }

  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(join(out, 'libexec', 'git-core'), { recursive: true })
  fs.mkdirSync(join(out, 'etc'), { recursive: true })
  for (const rel of BINARIES) {
    execFileSync('lipo', ['-create', join(trees.arm64, rel), join(trees.x64, rel), '-output', join(out, rel)])
  }
  // Same program; it picks the scheme from the name it was started as. A link, as upstream ships it.
  fs.symlinkSync('git-remote-http', join(out, 'libexec/git-core/git-remote-https'))
  fs.copyFileSync(join(trees.arm64, 'etc/gitconfig'), join(out, 'etc/gitconfig'))
  fs.writeFileSync(stamp, `${VERSION}\n`)
  console.log(`mas-git: ${VERSION} → build/mas-git`)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
