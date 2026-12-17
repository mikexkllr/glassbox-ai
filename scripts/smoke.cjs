// Starts the built app the way a user does and passes once the first screen is drawn.
// Types, unit tests and the build all stay green when a dependency cannot load in
// Electron, so this is the only check that catches an app that crashes on launch.
//   npm run build && npm run smoke
const { app } = require('electron')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const done = (code, msg) => {
  console.log(`smoke: ${msg}`)
  app.exit(code)
}
const fail = (e) => done(1, `FAILED ${(e && e.stack) || e}`)

process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)
setTimeout(() => fail('nothing on screen after 60 s'), 60_000)

// Never touch a real profile.
app.setPath('userData', mkdtempSync(join(tmpdir(), 'glassbox-smoke-')))
app.on('web-contents-created', (_e, wc) => {
  wc.on('preload-error', (_ev, _path, e) => fail(e))
  wc.on('render-process-gone', (_ev, d) => fail(`window died: ${d.reason}`))
  wc.on('did-finish-load', async () => {
    for (;;) {
      const ok = await wc.executeJavaScript(
        `!!window.glassbox && (document.getElementById('root')?.innerText.trim().length ?? 0) > 20`
      )
      if (ok) return done(0, `ok on ${process.platform} ${process.arch}`)
      await new Promise((r) => setTimeout(r, 200))
    }
  })
})

import(pathToFileURL(join(__dirname, '..', 'out', 'main', 'index.js')).href).catch(fail)
