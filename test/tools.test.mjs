import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { listToolNames, toolCounts } from '../src/tools.mjs';
import { board, DATE, flags, pin, section, setup } from './helpers/tool-harness.mjs';

test('registered operations depend on explicit opt-ins', () => {
  assert.deepEqual(toolCounts({}), {
    total: 26,
    read: 26,
    write: 0,
    delete: 0,
  });
  assert.equal(listToolNames({ PINTEREST_ENABLE_DELETES: '1' }).length, 26);
  assert.equal(listToolNames({ PINTEREST_ENABLE_WRITES: '1' }).length, 34);
  assert.equal(listToolNames({ ...flags }).length, 37);
  assert.equal(listToolNames({ ...flags, PINTEREST_MEDIA_DIR: 'relative' }).length, 37);
  assert.equal(listToolNames({ ...flags, PINTEREST_MEDIA_DIR: tmpdir() }).length, 38);
});
const cases = [
  ['get_profile', {}, 'GET', '/user_account'],
  ['account_analytics', DATE, 'GET', '/user_account/analytics'],
  ['top_pins', { ...DATE, sort_by: 'SAVE' }, 'GET', '/user_account/analytics/top_pins'],
  [
    'top_video_pins',
    { ...DATE, sort_by: 'VIDEO_START' },
    'GET',
    '/user_account/analytics/top_video_pins',
  ],
  ['list_followers', {}, 'GET', '/user_account/followers'],
  ['list_following', {}, 'GET', '/user_account/following'],
  ['list_followed_boards', {}, 'GET', '/user_account/following/boards'],
  ['list_linked_businesses', {}, 'GET', '/user_account/businesses'],
  ['list_websites', {}, 'GET', '/user_account/websites'],
  ['list_boards', {}, 'GET', '/boards'],
  ['get_board', board, 'GET', '/boards/123'],
  ['list_board_pins', board, 'GET', '/boards/123/pins'],
  ['list_sections', board, 'GET', '/boards/123/sections'],
  ['list_section_pins', section, 'GET', '/boards/123/sections/456/pins'],
  ['list_pins', {}, 'GET', '/pins'],
  ['get_pin', pin, 'GET', '/pins/789'],
  ['pin_analytics', { ...pin, ...DATE, metric_types: ['SAVE'] }, 'GET', '/pins/789/analytics'],
  [
    'multi_pin_analytics',
    { pin_ids: ['123', '124'], ...DATE, metric_types: ['SAVE'] },
    'GET',
    '/pins/analytics',
  ],
  ['list_media', {}, 'GET', '/media'],
  ['get_media', { media_id: '123' }, 'GET', '/media/123'],
  ['search_boards', { query: 'art' }, 'GET', '/search/boards'],
  ['search_pins', { query: 'fox' }, 'GET', '/search/pins'],
  ['search_partner_pins', { term: 'cat', country_code: 'AU' }, 'GET', '/search/partner/pins'],
  [
    'trending_keywords',
    { region: 'GB+IE', trend_type: 'growing' },
    'GET',
    '/trends/keywords/GB%2BIE/top/growing',
  ],
  ['create_board', { name: 'Saved', privacy: 'SECRET' }, 'POST', '/boards'],
  ['update_board', { ...board, name: 'Art' }, 'PATCH', '/boards/123'],
  ['delete_board', { ...board, confirm: true }, 'DELETE', '/boards/123'],
  ['create_section', { ...board, name: 'Footwear' }, 'POST', '/boards/123/sections'],
  ['update_section', { ...section, name: 'Shoes' }, 'PATCH', '/boards/123/sections/456'],
  ['delete_section', { ...section, confirm: true }, 'DELETE', '/boards/123/sections/456'],
  [
    'create_pin',
    {
      ...board,
      media_source: {
        source_type: 'image_url',
        url: 'https://example.org/img.png',
      },
      title: 'Art',
    },
    'POST',
    '/pins',
  ],
  ['update_pin', { ...pin, title: 'A new title' }, 'PATCH', '/pins/789'],
  ['save_pin', { ...pin, ...board }, 'POST', '/pins/789/save'],
  ['delete_pin', { ...pin, confirm: true }, 'DELETE', '/pins/789'],
  ['follow_user', { username: 'example_user' }, 'POST', '/user_account/following/example_user'],
];
test('fixture covering every non-upload operation: correct route, verb, fixed host, bearer and JSON', async (t) => {
  assert.equal(cases.length + 2, listToolNames(flags).length); // The two ranking tools have their own tests.
  for (const [name, args, method, path] of cases)
    await t.test(name, async () => {
      const s = setup({ ...flags });
      const out = await s.call(name, args);
      assert.equal(out.isError, undefined, out.content[0].text);
      const { url, opt } = s.calls[0];
      assert.equal(url.origin, 'https://api.pinterest.com');
      assert.equal(url.pathname, '/v5' + path);
      assert.equal(opt.method, method);
      assert.equal(opt.headers.Authorization, 'Bearer FAKE_TEST_TOKEN');
      assert.equal(opt.redirect, 'error');
      if (method === 'DELETE' || method === 'GET') assert.equal(opt.body, undefined);
      if (name === 'save_pin') assert.deepEqual(JSON.parse(opt.body), board);
      if (name === 'create_pin') assert.deepEqual(JSON.parse(opt.body), args);
      if (name === 'follow_user') assert.deepEqual(JSON.parse(opt.body), {});
    });
});
test('opaque bookmarks are safe and API array styles follow spec', async () => {
  const s = setup();
  let r = await s.call('list_boards', { page_size: 2 });
  const next = JSON.parse(r.content[0].text).bookmark;
  await s.call('list_boards', { page_size: 2, bookmark: next });
  assert.equal(s.calls[1].url.searchParams.get('bookmark'), next);
  await s.call('multi_pin_analytics', {
    ...DATE,
    pin_ids: ['0123', '12345678901234567890'],
    metric_types: ['SAVE', 'IMPRESSION'],
  });
  assert.equal(s.calls[2].url.searchParams.get('metric_types'), 'SAVE,IMPRESSION');
  assert.deepEqual(s.calls[2].url.searchParams.getAll('pin_ids'), ['0123', '12345678901234567890']);
});
test('invalid arguments, attempted overrides, empty patches and disabled permissions never issue requests', async () => {
  const s = setup({ ...flags });
  for (const [n, a] of [
    ['get_board', { board_id: '../pins' }],
    ['list_boards', { page_size: 251 }],
    ['get_profile', { url: 'https://example.com' }],
    ['update_board', board],
    ['delete_pin', pin],
    ['delete_pin', { ...pin, confirm: false }],
    ['search_partner_pins', { term: 'foo', country_code: 'VN' }],
    ['account_analytics', { ...DATE, end_date: '2026-09-30' }],
    [
      'create_pin',
      {
        ...board,
        media_source: { source_type: 'image_url', url: 'http://example.org/a' },
      },
    ],
    ['save_pin', { ...pin, ...board, x: 'bad' }],
  ]) {
    const r = await s.call(n, a);
    assert.equal(r.isError, true, n);
  }
  s.env.PINTEREST_ENABLE_DELETES = '0';
  assert.equal((await s.call('delete_board', { ...board, confirm: true })).isError, true);
  s.env.PINTEREST_ENABLE_WRITES = '0';
  assert.equal((await s.call('create_board', { name: 'x' })).isError, true);
  assert.equal(s.calls.length, 0);
});
test('updates preserve explicit nulls for clearing optional fields', async () => {
  const s = setup({ ...flags });
  await s.call('update_pin', {
    pin_id: '77',
    board_section_id: null,
    title: null,
    link: null,
  });
  assert.deepEqual(JSON.parse(s.calls[0].opt.body), {
    board_section_id: null,
    title: null,
    link: null,
  });
  await s.call('update_board', { board_id: '88', description: null });
  assert.deepEqual(JSON.parse(s.calls[1].opt.body), { description: null });
});
