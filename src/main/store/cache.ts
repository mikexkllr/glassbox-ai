import { app } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as crypto from 'node:crypto'
import type { CourseSummary, PersistedSession } from '@shared/types'

function sessionsDir(): string {
  return path.join(app.getPath('userData'), 'sessions')
}

function safeName(key: string): string {
  // Hash the full key so long repo paths or branch names can never be truncated
  // or sanitized into the same filename — which would serve the wrong cached
  // walkthrough for a different repo/branch.
  return crypto.createHash('sha1').update(key).digest('hex')
}

export async function loadSession(key: string): Promise<PersistedSession | null> {
  try {
    const raw = await fs.promises.readFile(path.join(sessionsDir(), safeName(key) + '.json'), 'utf8')
    return JSON.parse(raw) as PersistedSession
  } catch {
    return null
  }
}

/** How many courses the start screen offers to resume. */
const MAX_COURSES = 12

/**
 * Courses that can be picked up again, most recent first. Sessions saved before
 * the snapshot was stored with them can't be reopened on their own, and one
 * whose repository has since moved has nothing to show code from — skip both.
 */
export async function listCourses(): Promise<CourseSummary[]> {
  let names: string[]
  try {
    names = (await fs.promises.readdir(sessionsDir())).filter((n) => n.endsWith('.json'))
  } catch {
    return []
  }
  const courses = await Promise.all(
    names.map(async (name): Promise<CourseSummary | null> => {
      try {
        const s = JSON.parse(await fs.promises.readFile(path.join(sessionsDir(), name), 'utf8')) as PersistedSession
        if (!s.diff || !s.overview || !fs.existsSync(s.repoPath)) return null
        return {
          key: s.key,
          repoPath: s.repoPath,
          title: s.overview.title,
          mode: s.diff.mode ?? 'pr',
          topic: s.diff.topic,
          base: s.base,
          feature: s.feature,
          done: s.overview.sections.filter((p) => s.walked?.includes(p.id)).length,
          total: s.overview.sections.length,
          updatedAt: s.updatedAt
        }
      } catch {
        return null // half-written or foreign file — not worth failing the start screen over
      }
    })
  )
  return courses
    .filter((c): c is CourseSummary => !!c)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_COURSES)
}

export async function saveSession(session: PersistedSession): Promise<void> {
  await fs.promises.mkdir(sessionsDir(), { recursive: true })
  const file = path.join(sessionsDir(), safeName(session.key) + '.json')
  // Write beside it and rename: quitting mid-write must not cost someone their course.
  const tmp = `${file}.${crypto.randomUUID()}.tmp`
  try {
    // A walkthrough quotes the user's own source. Owner-only, like the config.
    await fs.promises.writeFile(tmp, JSON.stringify({ ...session, updatedAt: Date.now() }, null, 2), {
      encoding: 'utf8',
      mode: 0o600
    })
    await fs.promises.rename(tmp, file)
  } catch (e) {
    await fs.promises.rm(tmp, { force: true })
    throw e
  }
}
