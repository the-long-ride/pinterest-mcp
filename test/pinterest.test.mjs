import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuthError } from '../src/auth.mjs';
import { makePinterestClient } from '../src/pinterest.mjs';
import { flags, pin, setup } from './helpers/tool-harness.mjs';

test('Pinterest 401,403,429,5xx errors are actionable but private details remain absent', async () => {
  for (const [status, hint] of [
    [401, /Reauthorize/],
    [403, /scope/],
    [429, /Retry after 60 seconds/],
    [503, /may have succeeded/],
  ]) {
    const s = setup(
      { ...flags },
      () =>
        new Response('PRIVATE_TEXT FAKE_TEST_TOKEN', {
          status,
          headers: { 'retry-after': '60' },
        }),
    );
    const r = await s.call('create_board', { name: 'abc' });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, hint);
    assert.doesNotMatch(r.content[0].text, /PRIVATE_TEXT|FAKE_TEST_TOKEN/);
    assert.equal(s.calls.length, 1);
  }
});
test('rejected fetch avoids exposing details, never replays, warns on uncertain write; media strips signed capability data', async () => {
  const s = setup({ ...flags }, () => {
    throw new Error('FAKE_TEST_TOKEN');
  });
  const r = await s.call('create_board', { name: 'ab' });
  assert.match(r.content[0].text, /may have succeeded/);
  assert.equal(s.calls.length, 1);
  assert.doesNotMatch(r.content[0].text, /FAKE_TEST_TOKEN/);
  const media = setup({}, () =>
    Response.json({
      items: [
        {
          media_id: '10',
          status: 'ready',
          upload_parameters: { secret: 1 },
          upload_url: 'signed',
        },
      ],
    }),
  );
  const v = await media.call('list_media', {});
  assert.deepEqual(JSON.parse(v.content[0].text), {
    items: [{ media_id: '10', status: 'ready' }],
  });
});
test('reject empty, oversized and non-JSON read; successful 204 delete', async () => {
  for (const response of [
    () => new Response(''),
    () => new Response('oops'),
    () => new Response('a'.repeat(2 * 1024 * 1024 + 1)),
    () => new Response('', { headers: { 'content-length': '4000000' } }),
  ]) {
    const s = setup({}, response);
    assert.equal((await s.call('get_profile', {})).isError, true);
  }
  const s = setup({ ...flags }, () => new Response(null, { status: 204 }));
  assert.deepEqual(
    JSON.parse((await s.call('delete_pin', { ...pin, confirm: true })).content[0].text),
    { success: true },
  );
});
test('token and path checks run before any outgoing network I/O', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    throw new Error();
  };
  for (const token of [null, 'fake\nvalue', '']) {
    const c = makePinterestClient({
      getAccessToken: async () => token,
      fetchImpl,
    });
    await assert.rejects(c.request('GET', '/boards'), /token/);
  }
  const c = makePinterestClient({
    getAccessToken: async () => 'FAKE',
    fetchImpl,
  });
  for (const p of [
    '//example.com',
    '/boards/../oauth/token',
    '/boards/%2Ffake',
    '/user_account?other=true',
    'https://example.org',
  ])
    await assert.rejects(c.request('GET', p), /Invalid API route/);
  assert.equal(calls, 0);
});
test('credential failures give the safe local reason and hide unexpected errors', async () => {
  const fetchImpl = () => assert.fail('unexpected request');
  const client = (error) =>
    makePinterestClient({
      getAccessToken: async () => {
        throw error;
      },
      fetchImpl,
    });
  await assert.rejects(
    client(new AuthError('OAuth store is busy.')).request('GET', '/boards'),
    /No usable Pinterest token\. OAuth store is busy\./,
  );
  await assert.rejects(
    client(new Error('PRIVATE_TEXT')).request('GET', '/boards'),
    (e) => /run the local login command/.test(e.message) && !/PRIVATE_TEXT/.test(e.message),
  );
});
test('isolated MP4 import: validate selected file, no arbitrary network destination, no account token in upload, no return of signed fields', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pinterest-media-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mp4 = Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]);
  await writeFile(join(dir, 'art.mp4'), mp4);
  await writeFile(join(dir, 'bad.mp4'), 'no');
  const reg = {
    media_id: '1234',
    upload_url: 'https://pinterest-media-upload.s3-accelerate.amazonaws.com/',
    upload_parameters: {
      key: 'fake-key',
      policy: 'fake-policy',
      'x-amz-signature': 'fake-signature',
    },
  };
  const s = setup({ ...flags, PINTEREST_MEDIA_DIR: dir }, (url, opt, n) => {
    if (n === 1) {
      assert.equal(url.pathname, '/v5/media');
      assert.deepEqual(JSON.parse(opt.body), { media_type: 'video' });
      return Response.json(reg);
    }
    assert.equal(url.origin, 'https://pinterest-media-upload.s3-accelerate.amazonaws.com');
    assert.equal(opt.headers, undefined);
    assert.equal(opt.redirect, 'error');
    assert.equal(opt.body.get('file').name, 'art.mp4');
    assert.equal(opt.body.get('file').size, 12);
    return new Response(null, { status: 204 });
  });
  const res = await s.call('upload_video', { filename: 'art.mp4' });
  assert.equal(res.isError, undefined);
  assert.equal(s.calls.length, 2);
  assert.doesNotMatch(res.content[0].text, /policy|signature|fake-key/i);
  assert.equal(JSON.parse(res.content[0].text).media_id, '1234');
  for (const f of ['../art.mp4', 'bad.mp4', 'missing.mp4', '/etc/passwd'])
    assert.equal((await s.call('upload_video', { filename: f })).isError, true);
  if (process.platform !== 'win32') {
    await symlink(join(dir, 'art.mp4'), join(dir, 'linked.mp4'));
    assert.equal((await s.call('upload_video', { filename: 'linked.mp4' })).isError, true);
  }
  assert.equal(s.calls.length, 2);
  const reject = setup({ ...flags, PINTEREST_MEDIA_DIR: dir }, () =>
    Response.json({ ...reg, upload_url: 'https://example.com/' }),
  );
  assert.equal((await reject.call('upload_video', { filename: 'art.mp4' })).isError, true);
  assert.equal(reject.calls.length, 1);
});
test('oversized requests, missing bodies and unknown statuses fail clearly', async () => {
  assert.throws(() => makePinterestClient({}), /getAccessToken is required/);
  const client = (response) =>
    makePinterestClient({ getAccessToken: async () => 'FAKE', fetchImpl: async () => response });
  const huge = { body: { text: 'x'.repeat(2 * 1024 * 1024) } };
  await assert.rejects(client().request('POST', '/pins', huge), /Request body exceeds 2 MiB/);
  await assert.rejects(
    client(new Response(null)).request('GET', '/pins'),
    /Missing Pinterest response/,
  );
  await assert.rejects(
    client(new Response('', { status: 418 })).request('GET', '/pins'),
    /HTTP 418\. Pinterest rejected/,
  );
  await assert.rejects(
    client(new Response('', { status: 429 })).request('GET', '/pins'),
    /Wait before retrying\.$/,
  );
  await assert.rejects(
    client(new Response('oops')).request('POST', '/pins'),
    /valid JSON\. The write may have succeeded/,
  );
  const broken = new ReadableStream({ start: (c) => c.error(new Error('PRIVATE_TEXT')) });
  await assert.rejects(client(new Response(broken)).request('GET', '/pins'), /could not be read/);
});
test('upload stops on missing settings, a bad registration or an unconfirmed transfer', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pinterest-media-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'art.mp4'), Buffer.from('\0\0\0\x0cftypisom', 'latin1'));
  await writeFile(join(dir, 'text.mp4'), 'not really a video');
  const signed = { key: 'k', policy: 'p', 'x-amz-signature': 's' };
  const upload = (
    registration,
    status = 204,
    name = 'art.mp4',
    env = { ...flags, PINTEREST_MEDIA_DIR: dir },
  ) => {
    const fetchImpl = async (url) =>
      String(url).startsWith('https://api.pinterest.com/')
        ? Response.json(registration)
        : new Response(status === 204 ? null : 'PRIVATE_TEXT', { status });
    return makePinterestClient({ getAccessToken: async () => 'FAKE', fetchImpl, env }).uploadVideo(
      name,
    );
  };
  const reg = {
    media_id: '1',
    upload_url: 'https://pinterest-media-upload.s3-accelerate.amazonaws.com/',
    upload_parameters: signed,
  };
  await assert.rejects(upload(reg, 204, 'art.mp4', flags), /PINTEREST_MEDIA_DIR/);
  await assert.rejects(upload(reg, 204, 'text.mp4'), /Not a readable regular MP4/);
  await assert.rejects(upload({}), /Unrecognized upload target/);
  await assert.rejects(
    upload({ ...reg, upload_parameters: { ...signed, acl: 'x' } }),
    /Unrecognized upload field/,
  );
  await assert.rejects(
    upload({ ...reg, upload_parameters: { key: 'k' } }),
    /Incomplete signed upload/,
  );
  await assert.rejects(upload(reg, 403), /Upload was not confirmed\. Check media_id 1/);
  assert.equal((await upload(reg)).uploaded, true);
});
