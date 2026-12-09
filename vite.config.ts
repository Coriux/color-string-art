import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: '/color-string-art/',
  plugins: [react()],
  test: {
    environment: 'node',
    setupFiles: ['tests/setup/silenceCanvas.ts'],
  },
})
