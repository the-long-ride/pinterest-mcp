---
schema_version: 1
id: "architecture.quality-gate"
title: "Lint, coverage, CI and releases"
kind: "architecture"
status: "partial"
summary: "Local and CI checks for formatting, size, duplication, unused code, import rules and coverage."
tags: ["lint", "ci", "coverage", "architecture", "oxlint", "knip", "jscpd"]
source_paths: ["scripts/architecture-lint.mjs", "scripts/lib/release-notes.mjs", "scripts/lib/source-policy.mjs", "scripts/lint.mjs", "scripts/loc-lint.mjs", "scripts/release-notes.mjs", "scripts/test/loc-lint.test.mjs", "scripts/test/quality-gate.test.mjs", "scripts/test/release-notes.test.mjs", "scripts/test/source-policy.test.mjs", "package.json", ".oxlintrc.json", ".jscpd.json", ".c8rc.json", "knip.json", ".github/workflows/quality-gate.yml", ".github/workflows/release.yml"]
related_specs: ["architecture.credentials", "feature.pinterest-tools", "interface.cli-and-transports"]
last_doc_update_at: "2026-12-26T19:10:46Z"
last_verified_at: "2026-12-26T19:10:46Z"
last_verified_code_commit: "unavailable"
last_source_change_commit: "unavailable"
last_source_change_at: "unavailable"
source_fingerprint: "sha256:061b8f0ff72dca04ad20a49802d24ce64adc91ff6fdfa7aaeeaaae6374d0dfa6"
---

# Lint, coverage, CI and releases

## Purpose and boundaries

Development checks only; none of this ships in the npm package. The import rules and command table live in `docs/architecture-rules.md`.

## Observable behavior

- `npm run lint` chains `lint:source`, `lint:loc`, `lint:dup`, `lint:unused`, `lint:dead` and `lint:architecture`; the first failure stops it.
- `lint:source` rejects `eval(` and shell `exec(` in `bin`, `src`, `scripts` and `test`.
- `lint:loc` reads `git ls-files`, so it fails outside a Git repository. `.mjs` files are limited to 350 lines, and compressed lines are rejected.
- `lint:dup` allows at most 3% duplicated lines; `lint:unused` treats `no-unused-vars` as an error; `lint:dead` finds unused files, exports and dependencies.
- `lint:architecture` compares each local import in `bin` and `src` with the `ALLOWED` map. Forbidden or computed imports report `ARCH-001`; missing or unlisted modules report `ARCH-002`.
- `test:coverage` requires 90% lines, statements, functions and branches over `bin` and `src`.

## Workflow

1. `static-checks` (Ubuntu, Node 26) runs formatting, lint and script tests.
2. `test-linux` runs the tests on Node 22.12.0 and 26, including the Unix file-permission test.
3. `coverage-windows` runs the coverage gate, because the DPAPI path only exists on Windows.
4. `gate` always runs and fails unless all three jobs succeeded.
5. On a `v*.*.*` tag, `release.yml` checks that the tag is on `main` and matches `package.json`, runs the quality gate, packs once, publishes that file to npm (trusted publishing, no stored token) and GitHub Packages, then creates the release page. See `docs/releasing.md`.

## Code map

- `scripts/architecture-lint.mjs`: `ALLOWED` import map and checker
- `scripts/lib/source-policy.mjs`: `sourceLimit()`, `countPhysicalLines()`, `looksArtificiallyCompressed()`
- `scripts/loc-lint.mjs`, `scripts/lint.mjs`: size and source checks
- `scripts/test/quality-gate.test.mjs`: proves the checks fail when they should
- `scripts/lib/release-notes.mjs`: `changelogSection()`, `contributorsTable()`, `releaseNotes()`
- `.github/workflows/quality-gate.yml`: CI jobs
- `.github/workflows/release.yml`: tag check, publishing and release page

## Interfaces and data

None found beyond the npm scripts and exit codes.

## Verification

Verified on Windows with Node 26: all lint commands, script tests and the coverage gate pass. Not verified: the GitHub workflow and the test suite on Linux have not been run.

## Related documentation

- [Credentials](credentials.md)
- [Pinterest tools](../features/pinterest-tools.md)
- [CLI and transports](../interfaces/cli-and-transports.md)

## Known limitations and open questions

- The architecture check covers local imports only, not what shared values are used for.
- Making `gate` a required check is a GitHub branch setting and is not in the code.
