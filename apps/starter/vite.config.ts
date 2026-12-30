import { readFileSync } from 'node:fs'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { sourceAlias } from '../../tools/aliases.ts'
import { renderPage } from '../../tools/render-page.ts'

export default defineConfig({
  root: 'apps/starter',
  plugins: [
    svelte({ configFile: false }),
    {
      name: 'starter-notices',
      apply: 'build',
      buildStart() {
        this.emitFile({
          type: 'asset',
          fileName: 'third-party-licenses.txt',
          source: readFileSync('node_modules/three/LICENSE', 'utf8'),
        })
      },
    },
    {
      name: 'starter-controls',
      async transformIndexHtml(html, { server }) {
        const markup = await renderPage<string>('@/starter/entry-server.ts', server)
        return html.replace('<!-- controls -->', () => markup)
      },
    },
  ],
  base: './',
  build: {
    rollupOptions: {
      // The source alias bypasses the package's sideEffects flag. Importing
      // createDialogs should leave the server-rendered components on the server.
      treeshake: { moduleSideEffects: (id) => !id.endsWith('/packages/svelte/index.ts') },
      output: {
        // Let the browser cache Three.js separately from edits to the rooms.
        manualChunks(id) {
          if (id.endsWith('/three/build/three.core.js')) return 'three-core'
          if (id.endsWith('/three/build/three.module.js')) return 'three-webgl'
        },
      },
    },
  },
  resolve: { alias: sourceAlias },
  server: { fs: { allow: [process.cwd()] } },
})
