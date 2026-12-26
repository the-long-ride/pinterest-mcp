// Prints the GitHub release page. Commits (GitHub API objects, one JSON array) come from stdin.
import { readFileSync } from 'node:fs';
import { releaseNotes } from './lib/release-notes.mjs';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const { GITHUB_REPOSITORY: repo, PREVIOUS_TAG: previousTag } = process.env;
if (!repo) throw new Error('Set GITHUB_REPOSITORY to owner/name.');
process.stdout.write(
  releaseNotes({
    name,
    version,
    repo,
    previousTag,
    changelog: readFileSync('CHANGELOG.md', 'utf8'),
    commits: JSON.parse(readFileSync(0, 'utf8')),
  }),
);
