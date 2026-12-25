import { createServer } from 'node:http'
import { createServer as vite } from 'vite'
import desk, { runTick } from '../api/desk.js'
const port = Number(process.env.PORT || 5173)
const server = createServer((req, res) => {
  if (!['localhost', '127.0.0.1'].includes(req.headers.host?.split(':')[0])) {
    res.writeHead(403)
    return res.end()
  }
  if (req.url.split('?')[0] === '/api/desk') return desk(req, res)
  let path
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  if (/^\/(?:server|api|tests|\.marketista|\.env|@fs)/i.test(path)) {
    res.writeHead(404)
    return res.end()
  }
  app.middlewares(req, res)
})
const app = await vite({
  server: {
    middlewareMode: true,
    hmr: { server },
    fs: {
      deny: [
        '**/.env*',
        '**/.marketista/**',
        '**/*.sqlite*',
        '**/server/**',
        '**/api/**',
      ],
    },
  },
})
server.listen(port, '127.0.0.1', () =>
  console.log('Marketista running at http://127.0.0.1:' + port),
)
if (!process.env.DATABASE_URL) {
  await runTick()
  setInterval(() => runTick().catch((e) => console.error(e.message)), 30000)
}
