import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const api = 'http://localhost:8000'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': api, '/photos': api, '/fake-pay': api } },
  test: { environment: 'jsdom', testTimeout: 10000 },
})
