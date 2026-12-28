import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deduplicateMerges } from '@/tools/release-notes/commits.ts'

const merge = {
  sha: '558cca7',
  message: 'fix(package): enable npm publishing for Mallware Etc.',
  pullRequest: { mergeCommitOid: '558cca7' },
  notes: [],
}
const original = { ...merge, sha: '1b4b7bf' }

test('the fix in PR #3 appears once and links to the original commit in either order', () => {
  assert.deepEqual(deduplicateMerges([merge, original]), [original])
  assert.deepEqual(deduplicateMerges([original, merge]), [original])
})

test('preserves independent commits, squash merges and changes unique to the merge', () => {
  const changes = [
    original,
    { ...original, sha: 'another' },
    { ...original, sha: 'direct', pullRequest: undefined },
    { ...merge, sha: 'squash', pullRequest: { mergeCommitOid: 'squash' } },
    { ...merge, message: 'feat(package): expose another entry point' },
  ]
  assert.deepEqual(deduplicateMerges([merge, ...changes]), changes)
  assert.deepEqual(deduplicateMerges([merge]), [merge])
})

test('keeps release notes supplied only by the merge and skips repeated notes', () => {
  const breaking = { title: 'BREAKING CHANGE', text: 'A new API is required' }
  const change = { ...original, notes: [breaking] }
  const summary = { ...merge, notes: [breaking] }
  assert.deepEqual(deduplicateMerges([summary, change]), [change])
  assert.deepEqual(deduplicateMerges([summary, original]), [summary, original])

  const extra = { ...summary, notes: [breaking, { title: 'RELEASE AS', text: '2.0.0' }] }
  assert.deepEqual(deduplicateMerges([extra, change]), [extra, change])
})
