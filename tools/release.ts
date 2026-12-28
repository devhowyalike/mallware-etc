import assert from 'node:assert/strict'

export type Git = (...args: string[]) => string
export type PullRequest = {
  number: number
  title: string
  user: { login: string }
  base: { ref: string }
  head: { ref: string; sha: string; repo: { full_name: string } | null }
  merged_at?: string | null
  merge_commit_sha?: string | null
}

const manifest = '.release-please-manifest.json'
const changelog = 'CHANGELOG.md'
const packages = ['package-lock.json', 'package.json']
const releaseFiles = [manifest, changelog, ...packages]

export function releaseVersion(read: (path: string) => string) {
  const data = JSON.parse(read(manifest))
  const version = data['.']
  assert.deepEqual(Object.keys(data), ['.'])
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'Invalid release version')
  assert.equal(JSON.parse(read('package.json')).version, version, 'Package version')
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, version, 'Lockfile version')
  assert.equal(lock.packages[''].version, version, 'Root package version in lockfile')
  // The first release has a plain heading. Later headings link to a comparison.
  const heading = /^## (.+)$/m.exec(read(changelog))?.[1]
  assert.ok(
    heading?.startsWith(`[${version}](`) || heading?.startsWith(`${version} (`),
    'Changelog version'
  )
  return version
}

export function metadataOnly(pr: PullRequest, repository: string, base: string, git: Git) {
  if (
    pr.user.login !== 'github-actions[bot]' ||
    pr.base.ref !== 'main' ||
    pr.head.repo?.full_name !== repository ||
    pr.head.ref !== 'release-please--branches--main--components--mallware-etc'
  ) {
    return false
  }

  const read = (file: string) => git('show', `HEAD:${file}`)
  const version = releaseVersion(read)
  assert.equal(pr.title, `chore(release): prepare ${version}`, 'Release PR title')

  // Only ordinary modifications to the four Release Please files qualify.
  const changes = git('diff', '--no-renames', '--name-status', '-z', base, 'HEAD')
  if (changes !== releaseFiles.map((file) => `M\0${file}\0`).join('')) return false
  if (git('diff', '--summary', base, 'HEAD')) return false

  // Reconstruct the exact version bump. Any other change to install behavior,
  // scripts, dependencies or conditional export order requires a full build.
  return packages.every((file) => {
    const expected = JSON.parse(git('show', `${base}:${file}`))
    expected.version = version
    if (file === 'package-lock.json') expected.packages[''].version = version
    return read(file) === `${JSON.stringify(expected, null, 2)}\n`
  })
}
