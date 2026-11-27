import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Shared PostgreSQL fixtures — avoid parallel file races on IDs/users.
    fileParallelism: false,
  },
})
