import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
const htmlInputs = Object.fromEntries(
  readdirSync(rootDir)
    .filter(file => file.endsWith('.html'))
    .map(file => [file.replace(/\.html$/, ''), resolve(rootDir, file)])
)

const spaRoutes = /^\/(login|player\/dashboard|admin\/dashboard|dashboard|admin|leaderboard|register|trivia|wordsmith|word-puzzles|draw-and-guess)(\/|$)/;

function rewriteSpaRoutes(server) {
  server.middlewares.use((req, _res, next) => {
    if (req.url && spaRoutes.test(req.url.split('?')[0])) {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      req.url = `/app.html${query}`;
    }
    next();
  });
}

export default defineConfig({
  optimizeDeps: {
    entries: ['index.html', 'app.html']
  },
  plugins: [
    react(),
    {
      name: 'spa-route-fallback',
      configureServer: rewriteSpaRoutes,
      configurePreviewServer: rewriteSpaRoutes
    }
  ],
  build: {
    rollupOptions: {
      input: htmlInputs
    }
  }
})
