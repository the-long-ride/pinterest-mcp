import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const json = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const node = (args, cwd = root) => {
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  return { status: r.status, output: r.stdout + r.stderr };
};
const tool = (name, entry) => path.join(root, 'node_modules', name, entry);
const oxlint = tool('oxlint', json('node_modules/oxlint/package.json').bin.oxlint);
const { bin: jscpdBin } = json('node_modules/jscpd/package.json');
const jscpd = tool('jscpd', typeof jscpdBin === 'string' ? jscpdBin : jscpdBin.jscpd);

function tempDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pinterest-gate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('every check is part of lint, and CI requires all of them', () => {
  const { scripts } = json('package.json');
  for (const name of ['source', 'loc', 'dup', 'unused', 'dead', 'architecture']) {
    assert.ok(scripts['lint:' + name], name);
    assert.ok(scripts.lint.split(' && ').includes('npm run lint:' + name), name);
  }
  assert.equal(scripts['lint:unused'], 'oxlint bin src test scripts');
  const workflow = readFileSync(path.join(root, '.github/workflows/quality-gate.yml'), 'utf8');
  for (const run of ['format:check', 'lint', 'test:scripts', 'test:coverage']) {
    assert.match(workflow, new RegExp('- run: npm run ' + run + '\\r?\\n'));
  }
  assert.match(workflow, /needs: \[static-checks, test-linux, coverage-windows\]/);
  assert.doesNotMatch(workflow, /continue-on-error|paths-ignore|paths:/);
});

test('coverage and duplication limits are not weakened', () => {
  const c8 = json('.c8rc.json');
  assert.equal(c8['check-coverage'], true);
  assert.deepEqual(c8.include, ['bin/**', 'src/**']);
  assert.equal(c8.exclude, undefined);
  for (const metric of ['lines', 'statements', 'functions', 'branches'])
    assert.ok(c8[metric] >= 90);
  const dup = json('.jscpd.json');
  assert.ok(dup.threshold <= 3);
  assert.deepEqual(dup.path, ['.']);
  assert.ok(!dup.ignore.some((p) => /\b(bin|src|test|scripts)\b/.test(p)));
});

test('unused code fails with the project config; used code passes', (t) => {
  const dir = tempDir(t);
  const config = path.join(root, '.oxlintrc.json');
  const lint = (code) => {
    writeFileSync(path.join(dir, 'sample.mjs'), code);
    return node([oxlint, '-c', config, dir]);
  };
  for (const code of [
    "import fs from 'node:fs';\nexport const a = 1;\n",
    'export function a() {\n  const unread = 1;\n}\n',
    'function dead() {}\nexport const a = 1;\n',
  ]) {
    const { status, output } = lint(code);
    assert.notEqual(status, 0, code);
    assert.match(output, /no-unused-vars/);
  }
  assert.equal(lint("import fs from 'node:fs';\nexport const a = () => fs.constants;\n").status, 0);
  assert.equal(json('.oxlintrc.json').rules['no-unused-vars'], 'error');
});

test('duplication check scans real files and fails on a clone', (t) => {
  const dir = tempDir(t);
  const scan = node([jscpd, '--reporters', 'json', '--output', dir]);
  assert.equal(scan.status, 0, scan.output);
  const report = JSON.parse(readFileSync(path.join(dir, 'jscpd-report.json'), 'utf8'));
  assert.ok(report.statistics.total.sources > 0);
  const copies = tempDir(t);
  for (const name of ['a.mjs', 'b.mjs'])
    cpSync(path.join(root, 'src/server.mjs'), path.join(copies, name));
  assert.notEqual(node([jscpd, '--threshold', '3', copies], copies).status, 0);
});

test('architecture check rejects forbidden, computed and unlisted modules', (t) => {
  const dir = tempDir(t);
  const script = path.join(root, 'scripts/architecture-lint.mjs');
  const reset = () =>
    ['bin', 'src'].forEach((d) =>
      cpSync(path.join(root, d), path.join(dir, d), { recursive: true }),
    );
  const expectFailure = (file, code, pattern) => {
    reset();
    writeFileSync(path.join(dir, file), code);
    const { status, output } = node([script], dir);
    assert.equal(status, 1);
    assert.match(output, pattern);
  };
  reset();
  assert.equal(node([script], dir).status, 0);
  const tools = readFileSync(path.join(root, 'src/tools.mjs'), 'utf8');
  expectFailure(
    'src/tools.mjs',
    "import './auth.mjs';\n" + tools,
    /ARCH-001 src\/tools\.mjs:1: must not import src\/auth\.mjs/,
  );
  expectFailure('src/tools.mjs', tools + '\nawait import(process.argv[2]);\n', /computed import/);
  expectFailure('src/extra.mjs', '', /ARCH-002 src\/extra\.mjs/);
  assert.match(node([script], tempDir(t)).output, /listed module is missing/);
});

test('no source file escapes the linted folders', () => {
  const roots = new Set(['bin', 'src', 'test', 'scripts', 'node_modules']);
  const stray = readdirSync(root, { withFileTypes: true }).filter(
    (e) =>
      (/\.[cm]?[jt]sx?$/.test(e.name) && e.isFile()) ||
      (e.isDirectory() &&
        !roots.has(e.name) &&
        !['docs', 'coverage'].includes(e.name) &&
        !e.name.startsWith('.')),
  );
  assert.deepEqual(
    stray.map((e) => e.name),
    [],
  );
});
