import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/* Poki wants its script in the head of the page, before the game */
const poki = {
  name: 'poki-sdk',
  transformIndexHtml: () => [{ tag: 'script', attrs: { src: 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js' }, injectTo: 'head' }],
}

export default defineConfig(({ mode }) => ({
  /* relative paths, so the game also runs from a sub folder, as on the game sites */
  base: './',
  plugins: [react(), tailwindcss(), mode === 'poki' && poki],
  build: { chunkSizeWarningLimit: 1500 },
}))
