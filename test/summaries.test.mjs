import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers/tool-harness.mjs';

const pin = (id, board_id, impression, save = 0) => ({
  id,
  board_id,
  title: 'Pin ' + id,
  pin_metrics: { '90d': { impression, save }, lifetime_metrics: { impression: 1000 - impression } },
});
const pages = {
  '': { items: [pin('1', '10', 5), pin('2', '20', 50)], bookmark: 'b' },
  b: { items: [pin('3', '10', 20), { id: '4', board_id: '10' }], bookmark: null },
};
const names = { items: [{ id: '10', name: 'Art' }] };
const serve = (url) =>
  Response.json(
    new URL(url).pathname === '/v5/boards'
      ? names
      : pages[new URL(url).searchParams.get('bookmark') ?? ''],
  );
const read = (out) => {
  assert.equal(out.isError, undefined, out.content[0].text);
  return JSON.parse(out.content[0].text);
};

test('rank_pins reads every page and sorts by the chosen period', async () => {
  const s = setup({}, serve);
  const recent = read(await s.call('rank_pins', { metric: 'impression', limit: 2 }));
  assert.deepEqual(
    recent.pins.map((p) => [p.id, p.value]),
    [
      ['2', 50],
      ['3', 20],
    ],
  );
  assert.deepEqual([recent.pins_scanned, recent.pins_with_metric, recent.complete], [4, 3, true]);
  assert.deepEqual(
    s.calls.map(({ url }) => [url.pathname, url.searchParams.get('pin_metrics')]),
    [
      ['/v5/pins', 'true'],
      ['/v5/pins', 'true'],
    ],
  );
  const lifetime = read(await s.call('rank_pins', { metric: 'impression', period: 'lifetime' }));
  assert.equal(lifetime.pins[0].id, '1');
});
test('rank_pins can stay on one board and stops at max_pins', async () => {
  const s = setup({}, serve);
  const out = read(await s.call('rank_pins', { metric: 'save', board_id: '10', max_pins: 2 }));
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].url.pathname, '/v5/boards/10/pins');
  assert.equal(s.calls[0].url.searchParams.get('page_size'), '2');
  assert.deepEqual([out.complete, out.stopped], [false, 'max_pins reached.']);
});
test('rank_boards totals, averages and names boards', async () => {
  const out = read(await setup({}, serve).call('rank_boards', { metric: 'impression' }));
  assert.deepEqual(out.boards, [
    { board_id: '20', value: 50, pins: 1, average: 50 },
    { board_id: '10', value: 25, pins: 2, name: 'Art', average: 12.5 },
  ]);
});
test('rank_boards keeps its ranking when board names fail', async () => {
  const s = setup({}, (url) =>
    new URL(url).pathname === '/v5/boards' ? new Response('', { status: 403 }) : serve(url),
  );
  assert.equal(read(await s.call('rank_boards', { metric: 'impression' })).boards.length, 2);
});
test('an error on the first page fails; a later one returns a partial ranking', async () => {
  const limited = () => new Response('PRIVATE_TEXT', { status: 429 });
  assert.equal((await setup({}, limited).call('rank_pins', { metric: 'save' })).isError, true);
  const s = setup({}, (url, _, n) => (n === 1 ? serve(url) : limited()));
  const out = read(await s.call('rank_pins', { metric: 'impression' }));
  assert.equal(out.complete, false);
  assert.match(out.stopped, /HTTP 429/);
  assert.equal(out.pins.length, 2);
});
test('the time budget and a repeated bookmark end the scan', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const slow = setup({}, (url) => {
    t.mock.timers.tick(31_000);
    return serve(url);
  });
  const late = read(await slow.call('rank_boards', { metric: 'impression' }));
  assert.equal(late.stopped, 'Time limit reached.');
  assert.equal(slow.calls.length, 1);
  const loop = setup({}, () => Response.json(pages['']));
  const out = read(await loop.call('rank_pins', { metric: 'impression' }));
  assert.deepEqual([out.stopped, loop.calls.length], ['Pinterest repeated a page.', 2]);
});
test('a metric nobody reports explains what is available', async () => {
  const out = read(await setup({}, serve).call('rank_pins', { metric: 'comment' }));
  assert.match(out.note, /Available: impression, save\./);
  const none = setup({}, () => Response.json({ items: [{ id: '1' }] }));
  assert.match(read(await none.call('rank_pins', { metric: 'save' })).note, /no metrics/);
});
