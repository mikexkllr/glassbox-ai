export interface User {
  id: number
  email: string
  passwordHash: string
}

const users: User[] = []
const sessions = new Map<string, number>()

export function findUser(email: string): User | undefined {
  return users.find((u) => u.email === email.toLowerCase())
}

export function saveSession(token: string, userId: number): void {
  sessions.set(token, userId)
}

export function userIdFor(token: string): number | undefined {
  return sessions.get(token)
}
