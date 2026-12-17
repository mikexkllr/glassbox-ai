import { userIdFor } from './store'

interface Request {
  headers: Record<string, string | undefined>
  userId?: number
}

export function requireLogin(req: Request, next: () => void, reject: (code: number) => void): void {
  const header = req.headers.authorization
  if (!header) return reject(401)
  const token = header.replace('Bearer ', '')
  const userId = userIdFor(token)
  if (userId === undefined) return reject(403)
  req.userId = userId
  next()
}
