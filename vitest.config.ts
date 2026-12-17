import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer') } },
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'] }
})
