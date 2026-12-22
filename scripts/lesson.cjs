// Plays the warm-up and the first lesson in the built app, from the start screen to the results, on a
// small sample repo with a saved course (test/sample), so it needs no API key.
//   npm run build && npm run test:lesson
const { app } = require('electron')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const root = join(__dirname, '..')
const tmp = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'glassbox-lesson-')))
let last = 'starting'
const done = (code, msg) => {
  console.log(`lesson: ${msg}`)
  app.exit(code)
}
const fail = (e) => done(1, `FAILED ${(e && e.stack) || e}\n  last screen: ${last}`)
process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)
setTimeout(() => fail('not finished after 4 minutes'), 240_000)

// The sample repo, as a real git repo.
const repo = join(tmp, 'sample')
fs.cpSync(join(root, 'test', 'sample'), repo, { recursive: true })
const { topic, overview, section } = JSON.parse(fs.readFileSync(join(repo, 'course.json'), 'utf8'))
fs.rmSync(join(repo, 'course.json'))
// Inside the sandboxed App Store build only the app's own git runs (see src/main/git/binary.ts).
const gitCore = process.mas ? join(process.resourcesPath, 'git', 'libexec', 'git-core') : null
const git = (...args) =>
  execFileSync(gitCore ? join(gitCore, 'git') : 'git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: gitCore ? { ...process.env, GIT_EXEC_PATH: gitCore } : process.env
  }).trim()
git('init', '-q', '-b', 'main')
git('add', '-A')
git('commit', '-q', '-m', 'sample')
const sha = git('rev-parse', 'HEAD')

// A profile with the course in it, the way the app saves one.
const profile = join(tmp, 'profile')
const diff = {
  repoPath: repo, base: 'main', feature: 'main', baseSha: sha, featureSha: sha, mergeBase: null,
  mode: 'topic', topic, files: [], totalAdditions: 0, totalDeletions: 0
}
const key = `${repo}::main::main::${sha}::${sha}::topic::${topic}`
fs.mkdirSync(join(profile, 'sessions'), { recursive: true })
fs.writeFileSync(join(profile, 'config.json'), JSON.stringify({ language: 'en', telemetry: false, prefetchNext: false }))
fs.writeFileSync(
  join(profile, 'sessions', `${createHash('sha1').update(key).digest('hex')}.json`),
  JSON.stringify({ key, repoPath: repo, diff, base: 'main', feature: 'main', overview, sections: { [section.id]: section }, walked: [], findings: [], updatedAt: Date.now() })
)
app.setPath('userData', profile)

/** Runs in the window. Does the one thing a learner would do next and says what it saw. */
function turn(played) {
  const on = (el) => el && !el.disabled
  const buttons = (within) => [...within.querySelectorAll('button')].filter(on)
  const named = (within, re) => buttons(within).find((b) => re.test(b.innerText.trim()))
  const lesson = document.querySelector('[data-overlay]')
  if (!lesson) {
    const go =
      [...document.querySelectorAll('[data-path-node] button')].find((b) => on(b) && /^(start|jump)/i.test(b.innerText.trim())) ??
      document.querySelectorAll('[data-path-node]')[played]?.querySelector('button') ??
      buttons(document).find((b) => /0\/\d+/.test(b.innerText))
    go?.click()
    return { at: 'outside', acted: !!go, text: document.body.innerText.slice(0, 120) }
  }
  const seen = { at: 'lesson', text: lesson.innerText.replace(/\s+/g, ' ').slice(0, 160), code: lesson.querySelectorAll('.code-surface span[style*="color"]').length }
  if (/total xp/i.test(seen.text)) {
    // The results count up before the button takes clicks.
    named(lesson, /^continue$/i)?.click()
    return { ...seen, at: 'results' }
  }
  const foot = lesson.querySelector('footer') ?? lesson
  const next = named(foot, /continue|next step/i) ?? named(foot, /^check$/i) ?? named(foot, /can.t tell/i) ?? named(foot, /^skip$/i)
  if (next) {
    next.click()
    return { ...seen, acted: true }
  }
  // Matching words to meanings: pair the first open word with a random open meaning until they fit.
  const [words, meanings] = [...lesson.querySelectorAll('.grid > div')].map(buttons)
  if (words?.length && meanings?.length) {
    words[0].click()
    setTimeout(() => meanings[Math.floor(Math.random() * meanings.length)].click(), 60)
    return { ...seen, acted: true, matching: true }
  }
  return { ...seen, acted: false }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let started = false
app.on('web-contents-created', (_e, wc) => {
  wc.on('preload-error', (_ev, _path, e) => fail(e))
  wc.on('render-process-gone', (_ev, d) => fail(`window died: ${d.reason}`))
  wc.on('unresponsive', () => fail('window stopped responding'))
  wc.on('did-finish-load', async () => {
    if (started) return
    started = true
    await wc.executeJavaScript(`window.__errors = []; addEventListener('error', (e) => __errors.push(e.message)); addEventListener('unhandledrejection', (e) => __errors.push(String(e.reason)))`)
    const screens = new Set()
    let code = 0
    let idle = 0
    let played = 0
    let before = ''
    for (;;) {
      await wait(350)
      const s = await wc.executeJavaScript(`(${turn})(${played})`)
      last = `${s.at}: ${s.text}`
      idle = s.acted ? 0 : idle + 1
      if (s.at !== 'results' && idle > 40) return fail('stuck: nothing left to press')
      if (s.at === 'lesson') screens.add(s.text)
      code = Math.max(code, s.code ?? 0)
      if (s.at === 'results' && before !== 'results') played++
      before = s.at
      if (played < 2) continue
      const errors = await wc.executeJavaScript('window.__errors')
      if (errors.length) return fail(`errors in the window: ${errors.join(' | ')}`)
      if (screens.size < 15) return fail(`only ${screens.size} screens, expected a full lesson`)
      if (!code) return fail('no coloured code was shown')
      return done(0, `finished on ${process.platform} ${process.arch}, ${screens.size} screens`)
    }
  })
})

import(pathToFileURL(join(root, 'out', 'main', 'index.js')).href).catch(fail)
