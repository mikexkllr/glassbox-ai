import { createHash, randomBytes } from 'node:crypto'
import { findUser, saveSession } from './store'

function hash(password: string): string {
  return createHash('sha256').update(password).digest('hex')
}

export function login(email: string, password: string): string | null {
  const user = findUser(email)
  if (!user) return null
  if (user.passwordHash !== hash(password)) {
    return null
  }
  const token = randomBytes(16).toString('hex')
  saveSession(token, user.id)
  return token
}
