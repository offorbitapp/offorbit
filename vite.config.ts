import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const FORK = process.env.OFFORBIT_FORK === '1'

/** Serves api/*.ts in development the way Vercel does in production. */
function api(): Plugin {
  return {
    name: 'offorbit-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = /^\/api\/([a-z0-9-]+)(?:\?|$)/.exec(req.url ?? '')
        const file = m && resolve(import.meta.dirname, `api/${m[1]}.ts`)
        if (!file || !existsSync(file)) return next()
        try {
          const mod = await server.ssrLoadModule(file)
          const handler = mod[req.method ?? 'GET']
          if (!handler) { res.statusCode = 405; return res.end() }
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const out: Response = await handler(
            new Request(`http://${req.headers.host}${req.url}`, {
              method: req.method, headers: { 'content-type': 'application/json' }, body: chunks.length ? Buffer.concat(chunks) : undefined,
            }),
          )
          res.statusCode = out.status
          out.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await out.arrayBuffer()))
        } catch (e) {
          server.ssrFixStacktrace(e as Error)
          console.error(e)
          res.statusCode = 500
          res.end(String(e))
        }
      })
    },
  }
}

/** With OFFORBIT_FORK=1 the dev server uses contracts deployed to a local fork and a test wallet. */
function fork(): Plugin {
  return {
    name: 'offorbit-fork',
    apply: 'serve',
    load(id) {
      if (FORK && id.endsWith('src/chain/deployments.ts')) {
        return `export const DEPLOYMENTS = ${readFileSync(resolve(import.meta.dirname, 'src/chain/deployments.fork.json'), 'utf8')}`
      }
    },
    transformIndexHtml() {
      if (FORK) return [{ tag: 'script', attrs: { type: 'module', src: '/tests/devwallet.ts' }, injectTo: 'head' }]
    },
  }
}

export default defineConfig({
  plugins: [react(), api(), fork()],
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  server: { port: 5188, strictPort: true },
})
