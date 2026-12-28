# Releasing Mallware Etc.

The core, Three.js and Svelte entry points share one version. See [GitHub Releases](https://github.com/devhowyalike/mallware-etc/releases) for published versions and the [changelog](CHANGELOG.md) for what changed.

## Review a release

1. Use [Conventional Commits](https://www.conventionalcommits.org/) on `main`. After verification passes, [Release Please](.github/workflows/release.yml) opens or updates a release PR when there are changes to release.
2. Check that the version in `chore(release): prepare <version>` matches the changelog and package files. Review the release notes and checks. If GitHub asks for permission to run checks on the bot's PR, choose **Approve and run workflows**.
3. Leave the PR open to collect more changes. Merging it approves publication to GitHub and npm. Once verification passes on `main`, Release Please tags the merge with the version number and creates the GitHub release.

If the merge message repeats a commit from the same PR, the [release notes filter](tools/release-notes/commits.ts) keeps the original commit link. Distinct entries and release notes unique to the merge are preserved.

## Publish to npm

The [release workflow](.github/workflows/release.yml) publishes only when Release Please creates a GitHub release on `main` in `devhowyalike/mallware-etc`. A separate job builds the released commit, checks the tag against the package version and tests the archive in a temporary app. The publish job receives that exact archive and verifies its integrity against the [npm registry](https://www.npmjs.com/package/mallware-etc).

Only the publish job can request an OpenID Connect token. It runs without checking out source, installing dependencies or running package scripts. Local builds, forks, pull requests and manual verification runs cannot start this job.

### Maintainer setup and recovery

- In the package's [npm trusted publisher settings](https://docs.npmjs.com/trusted-publishers/), authorize GitHub Actions for `devhowyalike/mallware-etc`, workflow `release.yml`, with direct publishing enabled. No npm token belongs in GitHub secrets. Check npm's deadline for the first publish after creating a trusted publisher.
- If publishing fails, check the GitHub release and the npm version before retrying. Rerun the failed publish job while its archive is available. It skips the upload when the version already exists and fails if the integrity differs.
- If the trusted publisher expires, a maintainer must recreate it on npm before retrying. Never change the contents of a released version to resolve an integrity mismatch.

## How verification works

- Ordinary PRs run `npm run verify`. After a merge, the workflow checks that the files on `main` match the exact Git tree that passed on the PR.
- Direct pushes, changed merges, missing or expired verification records and manual runs get the full suite.
- A release PR can skip the build and browser tests if it changes only the changelog, release manifest and package version fields. The title and all versions must agree. After the merge, the workflow checks those changes again and requires successful runs for both the PR and the previous `main` commit to skip the full suite.

## Version policy

[Release Please](release-please-config.json) maintains the [manifest](.release-please-manifest.json), package versions and changelog. Let it generate those changes from the commits since the last release.

| Change | Version change |
| --- | --- |
| `fix`, `perf`, `refactor` or `revert` | Patch |
| `feat` | Minor |
| Breaking change (`!` or a `BREAKING CHANGE` footer) | Minor during initial development (`0.x`), major thereafter |
| Documentation, CI, tests or chores alone | No release |

Treat changes to public entry points, exported types and documented behavior as compatibility decisions. For a breaking change, explain in the commit body how an app can migrate.
