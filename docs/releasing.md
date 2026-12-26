# Releasing

## One-time setup

npm releases use [trusted publishing](https://docs.npmjs.com/trusted-publishers): GitHub Actions proves its identity to npm, so there is no token to store. npm only allows this for a package that already exists, so the first version is published from your computer.

You need an npm account with two-factor authentication that owns the `the-long-ride` user or organization scope.

1. Publish the first version from an up-to-date, clean `main`:

   ```sh
   npm login
   npm publish
   ```

2. Tag that commit, as in step 4 below. The workflow skips npm because the version is already there, publishes to GitHub Packages and creates the release page.
3. When the next version is ready to release, trust this repository's release workflow:

   ```sh
   npx npm@latest trust github @the-long-ride/pinterest-mcp --file release.yml --repo the-long-ride/pinterest-mcp --allow-publish
   ```

   Or use the package's settings page on npmjs.com: user `the-long-ride`, repository `pinterest-mcp`, workflow `release.yml`, no environment, and allow `npm publish`.

Do step 3 no more than 2 days before that release: npm drops a new trusted publisher that has not published by then. If that happens, repeat it.

Renaming `release.yml` or the repository breaks publishing until you set up the trusted publisher again. GitHub Packages needs no setup.

## Each release

1. Update the version: `npm version 1.2.3 --no-git-tag-version`
2. Add a `## 1.2.3 – YYYY-MM-DD` section to `CHANGELOG.md`.
3. Commit, push to `main` and wait for the quality gate.
4. Tag it: `git tag v1.2.3`, then `git push origin v1.2.3`

The `Release` workflow then checks the tag, runs the quality gate, publishes to npm and GitHub Packages, and creates the release page with the npm link, changelog and contributors. If a step fails, fix the cause and re-run the failed jobs: versions already published are skipped. A version with a suffix, such as `1.2.3-beta.1`, is published under the npm tag `next` and marked as a pre-release.
