import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createServer, type ViteDevServer } from 'vite'
import { sourceAlias } from './aliases.ts'

// Keep the renderer and components in the same Svelte module graph.
// Production builds use a private middleware server without a listening port.
export async function renderPage<Result>(module: string, dev?: ViteDevServer): Promise<Result> {
  const server =
    dev ??
    (await createServer({
      configFile: false,
      resolve: { alias: sourceAlias },
      // A build or test must not invalidate a running dev server's optimized modules.
      cacheDir: 'node_modules/.vite-prerender',
      plugins: [svelte({ hot: false })],
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    }))
  try {
    const entry = await server.ssrLoadModule(module)
    return entry.renderApp()
  } finally {
    if (!dev) await server.close()
  }
}
