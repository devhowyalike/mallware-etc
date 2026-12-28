import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

function json(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

test('the package, lockfile and release notes agree on the framework version', () => {
  const tracked = json('.release-please-manifest.json')['.']
  const config = json('release-please-config.json').packages['.']
  // Until the first release PR, the manifest has no previous release to track.
  const version = tracked === '0.0.0' ? config['initial-version'] : tracked
  assert.ok(version)
  assert.equal(json('package.json').version, version)
  const lock = json('package-lock.json')
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)

  if (tracked !== '0.0.0') {
    const notes = readFileSync('CHANGELOG.md', 'utf8')
    // The first release has a plain heading. Later headings link to a comparison.
    const latest = /^## \[?([^\] ]+)/m.exec(notes)?.[1]
    assert.equal(latest, version)
  }
})
