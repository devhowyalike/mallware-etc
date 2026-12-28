import { GitHub, Manifest, registerPlugin } from 'release-please'
import { deduplicateMerges } from './commits.ts'

registerPlugin('deduplicate-merges', () => ({
  preconfigure: (strategies) => strategies,
  processCommits: deduplicateMerges,
  run: (pullRequests) => pullRequests,
}))

const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/')
const github = await GitHub.create({ owner, repo, token: process.env.GH_TOKEN })
const manifest = await Manifest.fromManifest(github, 'main', undefined, undefined, {
  plugins: ['deduplicate-merges'],
})

if (process.argv.includes('--dry-run')) {
  for (const pr of await manifest.buildPullRequests()) console.log(pr.body.toString())
} else {
  await manifest.createPullRequests()
}
