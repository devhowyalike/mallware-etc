import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Git, metadataOnly, type PullRequest } from './release.ts'

type Api = (path: string) => unknown
type Run = { id: number; head_sha: string; run_attempt: number; conclusion: string | null }
type Artifacts = { total_count: number; artifacts: { name: string; expired: boolean }[] }
type Push = { before: string; after: string }

function successfulRun(api: Api, event: 'push' | 'pull_request', sha: string) {
  const branch = event === 'push' ? '&branch=main' : ''
  const path = `actions/workflows/release.yml/runs?event=${event}${branch}&per_page=1&head_sha=${sha}`
  const runs = api(path) as { workflow_runs: Run[] } | undefined
  const latest = runs?.workflow_runs?.[0]
  return latest?.conclusion === 'success' && latest.head_sha === sha ? latest : undefined
}

// GitHub reports the branch tip for a PR run. Record the checked-out merge
// tree instead, and keep each retry's evidence separate.
function verificationName(pr: number, attempt: number, tree: string) {
  return `verified-${pr}-${attempt}-${tree}`
}

export function verificationSource(push: Push, repository: string, git: Git, api: Api) {
  const [sha, parent] = git('rev-list', '--parents', '-1', 'HEAD').trim().split(' ')
  if (sha !== push.after || !parent || parent !== push.before) return undefined
  const pulls = api(`commits/${sha}/pulls`) as PullRequest[] | undefined
  const pr = pulls?.find((p) => p.merged_at && p.base.ref === 'main' && p.merge_commit_sha === sha)
  if (!pr) return undefined

  // A release branch may be days behind main. Validate the actual merge,
  // including the title, even if we have to run the full suite afterward.
  const release = metadataOnly(pr, repository, parent, git)
  const run = successfulRun(api, 'pull_request', pr.head.sha)
  if (!run) return undefined

  const source = `PR #${pr.number} (run ${run.id})`
  if (release) {
    const previous = successfulRun(api, 'push', parent)
    return previous ? `${source} and main (run ${previous.id})` : undefined
  }

  const tree = git('rev-parse', 'HEAD^{tree}').trim()
  const name = verificationName(pr.number, run.run_attempt, tree)
  const result = api(`actions/runs/${run.id}/artifacts?name=${name}`) as Artifacts | undefined
  const artifact = result?.artifacts?.[0]
  if (result?.total_count !== 1 || artifact?.name !== name || artifact.expired !== false) {
    return undefined
  }
  return `${source} for tree ${tree}`
}

if (import.meta.main) {
  const {
    GITHUB_EVENT_PATH,
    GITHUB_EVENT_NAME,
    GITHUB_OUTPUT,
    GITHUB_REPOSITORY,
    GITHUB_RUN_ATTEMPT,
    RUNNER_TEMP,
  } = process.env
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH!, 'utf8'))
  const git: Git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
  const api: Api = (path) => {
    try {
      return JSON.parse(
        execFileSync('gh', ['api', `repos/${GITHUB_REPOSITORY}/${path}`], {
          encoding: 'utf8',
          stdio: 'pipe',
        })
      )
    } catch {
      console.log('Verification history unavailable.')
    }
  }
  const output = (key: string, value: string) => appendFileSync(GITHUB_OUTPUT!, `${key}=${value}\n`)

  if (GITHUB_EVENT_NAME === 'pull_request') {
    const pr = event.pull_request
    if (metadataOnly(pr, GITHUB_REPOSITORY!, 'HEAD^1', git)) {
      console.log('Validated release metadata. Skipping application checks.')
      output('verified', 'true')
    } else {
      const tree = git('rev-parse', 'HEAD^{tree}').trim()
      writeFileSync(join(RUNNER_TEMP!, 'tested-tree.txt'), `${tree}\n`)
      output('artifact', verificationName(pr.number, Number(GITHUB_RUN_ATTEMPT), tree))
    }
  } else if (GITHUB_EVENT_NAME === 'push') {
    const source = verificationSource(event, GITHUB_REPOSITORY!, git, api)
    if (source) {
      console.log(`Reusing successful verification from ${source}.`)
      output('verified', 'true')
    } else {
      console.log('No matching verification found. Running the full suite.')
    }
  }
}
