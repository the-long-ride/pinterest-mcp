import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { changelogSection, contributorsTable, releaseNotes } from '../lib/release-notes.mjs';

const read = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const commit = (login, type = 'User') => ({
  author: { login, type, avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
});
const changelog = '# Changelog\n\n## 1.10.0 – x\n\n- ten\n\n## 1.1.0 – x\n\n- one\n\n## 1.0.0\n';

test('changelog section is matched by exact version', () => {
  assert.equal(changelogSection(changelog, '1.1.0'), '- one');
  assert.equal(changelogSection(changelog, '1.10.0'), '- ten');
  assert.throws(() => changelogSection(changelog, '1.1'), /no section for 1\.1/);
  assert.throws(() => changelogSection(changelog, '1.0.0'), /is empty/);
});
test('contributors show avatar and username once, without bots or unlinked authors', () => {
  const html = contributorsTable([
    commit('ann'),
    commit('bob'),
    commit('bob'),
    commit('dependabot[bot]', 'Bot'),
    { author: null },
  ]);
  assert.equal(html.match(/<td/g).length, 2);
  assert.ok(html.indexOf('>bob<') < html.indexOf('>ann<'));
  assert.match(html, /<img src="https:\/\/avatars\.githubusercontent\.com\/u\/1\?v=4&#38;s=128"/);
  assert.equal(contributorsTable([{ author: null }]), '');
});
test('the current version has a complete release page', () => {
  const { name, version } = JSON.parse(read('package.json'));
  const base = {
    name,
    version,
    repo: 'o/r',
    changelog: read('CHANGELOG.md'),
    commits: [commit('ann')],
  };
  const notes = releaseNotes(base);
  assert.ok(notes.includes(`https://www.npmjs.com/package/${name}/v/${version}`));
  assert.match(notes, /## Changelog\n\n[\s\S]+## Contributors/);
  assert.match(notes, /\/commits\/v/);
  assert.match(releaseNotes({ ...base, previousTag: 'v0.0.9' }), /compare\/v0\.0\.9\.\.\.v/);
});
test('release workflow runs the quality gate before publishing to both registries', () => {
  const workflow = read('.github/workflows/release.yml');
  assert.match(workflow, /tags: \['v\*\.\*\.\*'\]/);
  assert.match(workflow, /uses: \.\/\.github\/workflows\/quality-gate\.yml/);
  assert.match(workflow, /needs: \[check, quality-gate\]/);
  assert.match(workflow, /registry\.npmjs\.org/);
  assert.match(workflow, /npm\.pkg\.github\.com/);
  assert.match(workflow, /id-token: write/);
  assert.doesNotMatch(workflow, /secrets\./);
});
