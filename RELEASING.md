# Releasing Mallware Etc.

The core, Three.js and Svelte entry points share one version. See [GitHub Releases](https://github.com/devhowyalike/mallware-etc/releases) for published versions and the [changelog](CHANGELOG.md) for what changed.

## Review a release

1. Use [Conventional Commits](https://www.conventionalcommits.org/) on `main`. After verification passes, [Release Please](.github/workflows/release.yml) opens or updates a release PR when there are changes to release.
2. Check that the version in `chore(release): prepare <version>` matches the changelog and package files. Review the release notes and checks. If GitHub asks for permission to run checks on the bot's PR, choose **Approve and run workflows**.
3. Leave the PR open to collect more changes. Merge it when you're ready to publish. Once verification passes on `main`, Release Please tags the merge with the version number and creates the GitHub release.

The workflow never runs `npm publish`. To install a particular release, check out its tag and follow the [installation guide](README.md#use-the-package-in-another-project).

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
