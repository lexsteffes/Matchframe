import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Die App wird unter https://<user>.github.io/matchframe/ veröffentlicht.
export default defineConfig({
  base: '/matchframe/',
  plugins: [react()],
})
