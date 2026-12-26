# Releasing

## One-time setup

1. On npm, own the `the-long-ride` user or organization scope.
2. Create a granular npm access token that can publish to that scope and works without a one-time code.
3. In GitHub, open Settings → Secrets and variables → Actions and add it as `NPM_TOKEN`.

GitHub Packages needs no setup. After the first release, you can set up npm trusted publishing for `release.yml` and delete the token.

## Each release

1. Update the version: `npm version 1.2.3 --no-git-tag-version`
2. Add a `## 1.2.3 – YYYY-MM-DD` section to `CHANGELOG.md`.
3. Commit, push to `main` and wait for the quality gate.
4. Tag it: `git tag v1.2.3`, then `git push origin v1.2.3`

The `Release` workflow then checks the tag, runs the quality gate, publishes to npm and GitHub Packages, and creates the release page with the npm link, changelog and contributors. If a step fails, fix the cause and re-run the failed jobs: versions already published are skipped. A version with a suffix, such as `1.2.3-beta.1`, is published under the npm tag `next` and marked as a pre-release.
