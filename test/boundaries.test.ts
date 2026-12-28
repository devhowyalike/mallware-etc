import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'

// Include types, re-exports and dynamic imports even if a build would tree-shake
// them. Only the app can depend on both the renderer and the UI.
const packages = {
  'packages/build': ['typescript'],
  'packages/core': ['@/core'],
  'packages/three': ['@/core', '@/three', 'three'],
  'packages/svelte': ['@/core', '@/svelte', 'svelte'],
  'apps/starter': ['@/core', '@/three', '@/svelte', '@/starter', 'three', 'svelte'],
}

function dependencies(file: string) {
  const source = readFileSync(file, 'utf8')
  return ts.preProcessFile(source, true, true).importedFiles.map((item) => item.fileName)
}

for (const [dir, allowed] of Object.entries(packages)) {
  test(dir + ' imports only its declared source dependencies', () => {
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.(ts|svelte)$/.test(name) || name === 'vite.config.ts') continue
      const file = join(dir, name)
      for (const specifier of dependencies(file)) {
        const valid = allowed.some((root) => specifier === root || specifier.startsWith(root + '/'))
        assert.ok(valid && !specifier.split('/').includes('..'), file + ' imports ' + specifier)
        // Building the example from the entry points keeps the public API usable.
        if (dir === 'apps/starter')
          assert.doesNotMatch(specifier, /^@\/(?:core|three|svelte)\//, file)
      }
    }
  })
}
