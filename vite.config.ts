import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  // Relative asset paths so the build works from any static host, including
  // a GitHub Pages project site served from /<repo-name>/.
  base: './',
})
