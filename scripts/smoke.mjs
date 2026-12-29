#!/usr/bin/env node
/**
 * Starts the packaged app on empty folders and checks that it works: the window
 * draws, a project and a task reach the disk, and the bundled whisper runs.
 *
 *   node scripts/smoke.mjs <executable> [--without-whisper]
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [executable, flag] = process.argv.slice(2)
if (!executable || !existsSync(executable)) throw new Error(`No app at ${executable}`)

const PORT = 9339
const base = mkdtempSync(join(tmpdir(), 'memodillo-smoke-'))
const vault = join(base, 'vault')
mkdirSync(join(base, 'data'))

// CI containers do not allow Chromium's sandbox on Linux.
const args = [`--remote-debugging-port=${PORT}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]
const app = spawn(executable, args, {
  env: { ...process.env, MEMODILLO_USER_DATA: join(base, 'data'), MEMODILLO_VAULT: vault },
  stdio: 'inherit'
})
const exited = new Promise((resolve) => app.once('exit', resolve))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function page() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (app.exitCode !== null) throw new Error(`The app quit with code ${app.exitCode}`)
    const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((response) => response.json(), () => [])
    const found = targets.find((target) => target.type === 'page')
    if (found) return found.webSocketDebuggerUrl
    await sleep(500)
  }
  throw new Error('No window after a minute')
}

async function evaluate(url, body) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('Could not reach the window'))
  })
  const answer = new Promise((resolve) => (socket.onmessage = (event) => resolve(JSON.parse(event.data))))
  const expression = `(async () => { ${body} })()`
  const params = { expression, awaitPromise: true, returnByValue: true }
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params }))
  const { result } = await answer
  socket.close()
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'Script failed')
  return result.result.value
}

try {
  const seen = await evaluate(
    await page(),
    `for (let i = 0; i < 60 && !document.querySelector('h1'); i++) await new Promise((r) => setTimeout(r, 500))
     const { folderId } = await window.memodillo.library.createFolder('Smoke')
     await window.memodillo.tasks.create({ title: 'It works', projectId: folderId })
     const { projects, tasks } = await window.memodillo.workspace.load()
     const whisper = await window.memodillo.whisper.status()
     return { drawn: Boolean(document.querySelector('h1')), projects: projects.length, tasks: tasks.length, whisper }`
  )
  const checks = {
    'window drawn': seen.drawn,
    'project and task saved': seen.projects === 1 && seen.tasks === 1,
    'task file on disk': existsSync(join(vault, 'Smoke', 'Task', 'It works.md'))
  }
  if (flag !== '--without-whisper') {
    checks['whisper bundled'] = seen.whisper.source === 'bundled'
    if (checks['whisper bundled']) execFileSync(seen.whisper.binaryPath, ['--help'], { stdio: 'ignore' })
  }
  for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`)
  if (Object.values(checks).includes(false)) process.exitCode = 1
} finally {
  app.kill()
  await Promise.race([exited, sleep(5000)])
  rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}
