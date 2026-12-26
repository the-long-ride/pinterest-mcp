import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { AuthError, getAccessToken, login } from '../src/auth.mjs';
import { save } from '../src/credential-store.mjs';
import { callback, entries, now, ok, opts } from './helpers/auth-harness.mjs';

const later = () => now() + 9_000_000;
const store = (dir) => ({ dir, file: path.join(dir, 'oauth.json') });

test('config directory must be absolute', async () => {
  await assert.rejects(
    getAccessToken({ env: { PINTEREST_CONFIG_DIR: 'relative' } }),
    /absolute private directory/,
  );
});
test('unreadable, malformed and wrong-version records ask for a new login', async (t) => {
  const o = await opts(t);
  const s = store(o.env.PINTEREST_CONFIG_DIR);
  await fs.writeFile(s.file, 'not json', { mode: 0o600 });
  await assert.rejects(getAccessToken(o), /Cannot read the saved Pinterest credentials/);
  await fs.writeFile(s.file, '{"version":2}', { mode: 0o600 });
  await assert.rejects(getAccessToken(o), /Cannot read the saved Pinterest credentials/);
  await save(s, { version: 1, client_id: 'test-app', access_token: 'has space', expires_at: 1 });
  await assert.rejects(getAccessToken(o), /Cannot read the saved Pinterest credentials/);
});
test('credential path that is a directory or oversized file is refused', async (t) => {
  const o = await opts(t);
  const { file } = store(o.env.PINTEREST_CONFIG_DIR);
  await fs.mkdir(file);
  await assert.rejects(getAccessToken(o), /private regular file/);
  await fs.rmdir(file);
  await fs.writeFile(file, 'x'.repeat(65537), { mode: 0o600 });
  await assert.rejects(getAccessToken(o), /private regular file/);
});
test('expired record without a refresh token asks for login and sends nothing', async (t) => {
  const o = await opts(t);
  await login({ ...o, fetchImpl: async () => ok({ ...entries, refresh_token: undefined }) });
  const fetchImpl = () => assert.fail('unexpected request');
  await assert.rejects(
    getAccessToken({ ...o, now: later, fetchImpl }),
    /token expired\. Run login again/,
  );
});
test('refresh keeps the old refresh token when Pinterest does not rotate it', async (t) => {
  const o = await opts(t);
  await login(o);
  const seen = [];
  const fetchImpl = async (_, init) => {
    seen.push(init.body.get('refresh_token'));
    return ok({ ...entries, refresh_token: undefined });
  };
  await getAccessToken({ ...o, now: later, fetchImpl });
  await getAccessToken({ ...o, now: () => later() + 9_000_000, fetchImpl });
  assert.deepEqual(seen, ['test-refresh', 'test-refresh']);
});
test('failed, non-JSON and incomplete token responses are safe AuthErrors', async (t) => {
  const o = await opts(t);
  for (const [fetchImpl, pattern] of [
    [() => Promise.reject(new Error('PRIVATE_TEXT')), /unreachable/],
    [async () => new Response('PRIVATE_TEXT'), /invalid OAuth response/],
    [async () => ok({ ...entries, access_token: '' }), /incomplete OAuth response/],
    [async () => ok({ ...entries, expires_in: -1 }), /incomplete OAuth response/],
    [async () => ok({ ...entries, token_type: 'mac' }), /incomplete OAuth response/],
  ]) {
    await assert.rejects(
      login({ ...o, fetchImpl }),
      (e) => e instanceof AuthError && pattern.test(e.message) && !/PRIVATE_TEXT/.test(e.message),
    );
  }
});
test('callback without a code is refused and keeps waiting for a valid one', async (t) => {
  const o = await opts(t);
  await login({
    ...o,
    onAuthorizationUrl: async (href) => {
      const missing = callback(href);
      missing.searchParams.delete('code');
      assert.equal((await fetch(missing)).status, 400);
      const noState = callback(href);
      noState.searchParams.delete('state');
      assert.equal((await fetch(noState)).status, 400);
      await fetch(callback(href));
    },
  });
  assert.equal(await getAccessToken(o), 'test-access');
});
test('malformed redirect and a failing URL presenter are reported', async (t) => {
  const o = await opts(t);
  const env = { ...o.env, PINTEREST_REDIRECT_URI: 'not a url' };
  await assert.rejects(login({ ...o, env }), /Register an exact/);
  const onAuthorizationUrl = () => Promise.reject(new Error('PRIVATE_TEXT'));
  await assert.rejects(login({ ...o, onAuthorizationUrl }), /Could not present/);
});
