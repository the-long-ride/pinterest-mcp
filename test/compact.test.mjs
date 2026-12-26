import test from 'node:test';
import assert from 'node:assert/strict';
import { flags, setup } from './helpers/tool-harness.mjs';

const image = (size) => ({ url: 'https://i.example/' + size + '.jpg', width: 1, height: 1 });
const pin = {
  id: '1',
  title: 'Fox',
  description: null,
  alt_text: '',
  board_id: '9',
  board_owner: { username: 'me' },
  is_owner: true,
  is_removable: true,
  dominant_color: '#ffffff',
  future_field: 0,
  media: { media_type: 'image', images: { '150x150': image('150'), '600x': image('600') } },
};
const slimPin = {
  id: '1',
  title: 'Fox',
  board_id: '9',
  is_owner: true,
  future_field: 0,
  media: { media_type: 'image', image_url: 'https://i.example/600.jpg' },
};
async function result(name, input, response) {
  const s = setup(flags, () => Response.json(response));
  const out = await s.call(name, input);
  assert.equal(out.isError, undefined, out.content[0].text);
  return { value: JSON.parse(out.content[0].text), url: s.calls[0].url };
}

test('Pin lists are trimmed by default; full returns everything and is not sent to Pinterest', async () => {
  const page = { items: [pin], bookmark: 'next' };
  assert.deepEqual((await result('list_pins', {}, page)).value, {
    items: [slimPin],
    bookmark: 'next',
  });
  const full = await result('list_pins', { full: true }, page);
  assert.deepEqual(full.value, page);
  assert.equal(full.url.searchParams.has('full'), false);
});
test('single Pins, empty pages and other owners keep what matters', async () => {
  assert.deepEqual((await result('get_pin', { pin_id: '1' }, pin)).value, slimPin);
  assert.deepEqual((await result('list_pins', {}, { items: [], bookmark: null })).value, {
    items: [],
  });
  const theirs = { ...pin, is_owner: false };
  const { value } = await result('get_pin', { pin_id: '1' }, theirs);
  assert.deepEqual(value.board_owner, { username: 'me' });
});
test('video and carousel media keep one preview each', async () => {
  const media = {
    media_type: 'multiple_mixed',
    items: [
      { title: 'A', link: null, images: { '1200x': image('1200') } },
      { cover_image_url: 'https://i.example/cover.jpg', video_url: 'https://v.example/x' },
    ],
  };
  const carousel = await result('get_pin', { pin_id: '1' }, { id: '1', media });
  assert.deepEqual(carousel.value.media, {
    media_type: 'multiple_mixed',
    items: [
      { title: 'A', image_url: 'https://i.example/1200.jpg' },
      { image_url: 'https://i.example/cover.jpg' },
    ],
  });
  const video = { media_type: 'video', cover_image_url: 'https://i.example/c.jpg', duration: 5 };
  const { value } = await result('get_pin', { pin_id: '1' }, { id: '1', media: video });
  assert.deepEqual(value.media, {
    media_type: 'video',
    image_url: 'https://i.example/c.jpg',
    duration: 5,
  });
});
test('boards, businesses and trends drop images and long histories', async () => {
  const board = { id: '9', name: 'Art', pin_count: 0, media: { pin_thumbnail_urls: ['x'] } };
  assert.deepEqual((await result('list_boards', {}, { items: [board] })).value.items, [
    { id: '9', name: 'Art', pin_count: 0 },
  ]);
  const business = [{ username: 'shop', image_large_url: 'x' }];
  assert.deepEqual((await result('list_linked_businesses', {}, business)).value, [
    { username: 'shop' },
  ]);
  const trends = [{ keyword: 'fox', pct_growth_yoy: 0, time_series: { '2026-01-01': 5 } }];
  const input = { region: 'US', trend_type: 'growing' };
  assert.deepEqual((await result('trending_keywords', input, { trends })).value, {
    trends: [{ keyword: 'fox', pct_growth_yoy: 0 }],
  });
});
test('analytics keep daily rows only when there are no totals', async () => {
  const range = { start_date: '2026-10-01', end_date: '2026-10-02' };
  const daily_metrics = [{ date: '2026-10-01', metrics: { SAVE: 1 } }];
  const all = { all: { daily_metrics, summary_metrics: { SAVE: 1 } } };
  assert.deepEqual((await result('account_analytics', range, all)).value, {
    all: { summary_metrics: { SAVE: 1 } },
  });
  assert.deepEqual((await result('account_analytics', { ...range, full: true }, all)).value, all);
  const noTotals = { all: { daily_metrics, summary_metrics: {} } };
  assert.deepEqual((await result('account_analytics', range, noTotals)).value, noTotals);
});
test('impossible dates and bad base64 are still rejected', async () => {
  const s = setup(flags);
  const dates = { start_date: '2026-02-30', end_date: '2026-03-01' };
  assert.equal((await s.call('account_analytics', dates)).isError, true);
  const media_source = { source_type: 'image_base64', content_type: 'image/png', data: 'data:a==' };
  assert.equal((await s.call('create_pin', { board_id: '1', media_source })).isError, true);
  assert.equal(s.calls.length, 0);
});
