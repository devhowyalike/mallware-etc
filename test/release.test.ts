import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { type Git, metadataOnly, type PullRequest, releaseVersion } from '@/tools/release.ts'
import { verificationSource } from '@/tools/verification.ts'

test('the package, lockfile and release notes agree on the framework version', () => {
  releaseVersion((path) => readFileSync(path, 'utf8'))
})

const repository = 'owner/mallware-etc'
const push = { before: 'base', after: 'merge' }
const release: PullRequest = {
  number: 7,
  title: 'chore(release): prepare 0.2.0',
  user: { login: 'github-actions[bot]' },
  base: { ref: 'main' },
  head: {
    ref: 'release-please--branches--main--components--mallware-etc',
    sha: 'tip',
    repo: { full_name: repository },
  },
  merged_at: '2026-12-28',
  merge_commit_sha: push.after,
}
const contributor = { ...release, user: { login: 'contributor' } }

function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`
}

function packages(version: string) {
  return {
    'package.json': json({ version, scripts: { test: 'node --test' } }),
    'package-lock.json': json({
      version,
      packages: { '': { version }, library: { version: '1.0.0' } },
    }),
  }
}

const changes = [
  '.release-please-manifest.json',
  'CHANGELOG.md',
  'package-lock.json',
  'package.json',
]
  .map((name) => `M\0${name}\0`)
  .join('')

function checkout(files: Record<string, string> = {}, diff = changes, summary = ''): Git {
  const head: Record<string, string> = {
    '.release-please-manifest.json': json({ '.': '0.2.0' }),
    'CHANGELOG.md': '## [0.2.0](compare)\n\n## 0.1.0 (2026-12-28)',
    ...packages('0.2.0'),
    ...files,
  }
  const base: Record<string, string> = packages('0.1.0')
  return (command, arg, ...rest) => {
    if (command === 'rev-list') return 'merge base tip'
    if (command === 'rev-parse') {
      assert.equal(arg, 'HEAD^{tree}')
      return 'tested-tree'
    }
    if (command === 'diff') {
      assert.deepEqual(rest.slice(-2), ['base', 'HEAD'])
      if (arg === '--summary') return summary
      assert.equal(arg, '--no-renames')
      return diff
    }
    assert.equal(command, 'show')
    const [ref, file] = arg.split(':')
    return (ref === 'HEAD' ? head : base)[file]
  }
}

test('only a release bot PR from the expected repo and branch can skip the application suite', () => {
  const qualifies = (pr: PullRequest) => metadataOnly(pr, repository, 'base', checkout())
  assert.ok(qualifies(release))
  for (const pr of [
    contributor,
    { ...release, base: { ref: 'other' } },
    { ...release, head: { ...release.head, ref: 'other' } },
    { ...release, head: { ...release.head, repo: { full_name: 'fork/mallware-etc' } } },
  ])
    assert.equal(qualifies(pr), false)
})

test('the release exception covers version fields only, including both lockfile versions', () => {
  const pkg = packages('0.2.0')
  for (const git of [
    checkout({}, `${changes}M\0packages/core/index.ts\0`),
    checkout({}, changes.replace('M\0CHANGELOG.md', 'D\0CHANGELOG.md')),
    checkout({}, changes, 'mode change 100644 => 100755 package.json'),
    checkout({ 'package.json': pkg['package.json'].replace('node --test', 'other') }),
    checkout({ 'package-lock.json': pkg['package-lock.json'].replace('1.0.0', '1.1.0') }),
  ])
    assert.equal(metadataOnly(release, repository, 'base', git), false)
})

test('inconsistent release details block publication', () => {
  const mismatches: Record<string, string>[] = [
    { '.release-please-manifest.json': json({ '.': 'bad' }) },
    { 'CHANGELOG.md': '## [0.1.0](compare)' },
    { 'package.json': packages('0.1.0')['package.json'] },
    { 'package-lock.json': packages('0.2.0')['package-lock.json'].replace('0.2.0', '0.1.0') },
    { 'package-lock.json': packages('0.1.0')['package-lock.json'].replace('0.1.0', '0.2.0') },
  ]
  for (const files of mismatches) {
    assert.throws(() => metadataOnly(release, repository, 'base', checkout(files)))
  }
  assert.throws(
    () => metadataOnly({ ...release, title: 'wrong' }, repository, 'base', checkout()),
    /title/
  )
})

const record = { name: 'verified-7-2-tested-tree', expired: false }
const evidence = { total_count: 1, artifacts: [record] }
function history(pr: PullRequest = contributor) {
  const runs: Record<string, unknown> = {
    'commits/merge/pulls': [pr],
    'actions/workflows/release.yml/runs?event=pull_request&per_page=1&head_sha=tip': {
      workflow_runs: [{ id: 21, run_attempt: 2, conclusion: 'success', head_sha: 'tip' }],
    },
    'actions/workflows/release.yml/runs?event=push&branch=main&per_page=1&head_sha=base': {
      workflow_runs: [{ id: 20, conclusion: 'success', head_sha: 'base' }],
    },
    'actions/runs/21/artifacts?name=verified-7-2-tested-tree': evidence,
  }
  return (path: string) => runs[path]
}

test('reuse the successful PR run only for the exact tested merge tree and run attempt', () => {
  const api = history()
  assert.equal(
    verificationSource(push, repository, checkout(), api),
    'PR #7 (run 21) for tree tested-tree'
  )
  for (const result of [
    undefined,
    { total_count: 0, artifacts: [] },
    { ...evidence, total_count: 2 },
    ...[
      { expired: true },
      { name: 'verified-8-2-tested-tree' },
      { name: 'verified-7-1-tested-tree' },
      { name: 'verified-7-2-tip' },
    ].map((diff) => ({ ...evidence, artifacts: [{ ...record, ...diff }] })),
  ]) {
    const lookup = (path: string) => (path.includes('/artifacts') ? result : api(path))
    assert.equal(verificationSource(push, repository, checkout(), lookup), undefined)
  }
})

test('direct pushes, stale merges and missing PR checks require a full run', () => {
  assert.equal(
    verificationSource(push, repository, checkout(), () => undefined),
    undefined
  )
  assert.equal(
    verificationSource({ ...push, before: 'earlier' }, repository, checkout(), history()),
    undefined
  )
  for (const pr of [
    { ...contributor, merged_at: null },
    { ...contributor, merge_commit_sha: 'other' },
    { ...contributor, base: { ref: 'other' } },
  ])
    assert.equal(verificationSource(push, repository, checkout(), history(pr)), undefined)
})

test('release metadata needs a successful PR and successful verification of the actual prior main', () => {
  const api = history(release)
  const withoutBuild = (path: string) => (path.includes('/artifacts') ? undefined : api(path))
  assert.equal(
    verificationSource(push, repository, checkout(), withoutBuild),
    'PR #7 (run 21) and main (run 20)'
  )
  for (const event of ['pull_request', 'push']) {
    const head_sha = event === 'push' ? 'base' : 'tip'
    for (const run of [
      { head_sha, conclusion: 'failure' },
      { head_sha, conclusion: 'cancelled' },
      { head_sha, conclusion: null },
      { head_sha: 'wrong', conclusion: 'success' },
      undefined,
    ]) {
      const lookup = (path: string) =>
        path.includes(`event=${event}`) ? { workflow_runs: [run] } : api(path)
      assert.equal(verificationSource(push, repository, checkout(), lookup), undefined)
    }
  }
  assert.throws(
    () => verificationSource(push, repository, checkout(), history({ ...release, title: 'wrong' })),
    /title/
  )
})
