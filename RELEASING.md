# Releasing Mallware Etc.

Mallware Etc. has one version for the core, Three.js and Svelte entry points.
Neshaminy Mall 3D and other apps choose when to upgrade.

## Review a release

1. Use [Conventional Commits](https://www.conventionalcommits.org/) on `main`.
   After `npm run verify` passes, [Release Please](.github/workflows/release.yml)
   opens or updates a pull request titled `chore(release): prepare <version>`.
2. Review the proposed version, `CHANGELOG.md`, package files and checks.
   If GitHub asks for approval to run checks on the bot's PR, choose
   **Approve and run workflows**. You can leave the PR open to collect more changes.
3. Merge the release PR only when ready to publish the GitHub release.
   After verification passes on `main`, Release Please tags that commit
   with the version number (for example, `0.1.0`) and creates the GitHub release.

The npm package remains private. The workflow never runs `npm publish`.
Run `npm pack` from a verified checkout of the tag to create an installable archive
that includes the release notes. See the [installation guide](README.md#use-the-package-in-another-project).

## Version policy

The [configuration](release-please-config.json) sets the initial release to `0.1.0`.
The generated manifest starts at `0.0.0` until Release Please prepares the first PR.
The first changelog starts after the original source import, which predates the final project name.
Let Release Please maintain the manifest, package versions and changelog.

| Change | Before 1.0 | From 1.0 onward |
| --- | --- | --- |
| `fix`, `perf`, `refactor` or `revert` | Patch | Patch |
| `feat` | Minor | Minor |
| Breaking change (`!` or a `BREAKING CHANGE` footer) | Minor | Major |
| Documentation, tests or chores alone | No release | No release |

For a breaking change, explain in the commit body how an app can migrate.
The public entry points, exported types and documented behavior are the
compatibility boundary. Reserve `1.0.0` for a deliberate decision to stabilize them.
