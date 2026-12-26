// Read-only tools that page through Pins themselves and return only the ranking.
import { z } from 'zod';
import { id } from './catalog-schemas.mjs';
import { compactPin } from './compact.mjs';

const PAGE = 100;
// No new page is started after this, so a slow scan ends before MCP clients give up (often 60 s).
const TIME_BUDGET_MS = 30_000;
const PERIODS = { '90d': '90d', lifetime: 'lifetime_metrics' };

const rankInput = {
  metric: z
    .enum(['impression', 'save', 'pin_click', 'clickthrough', 'reaction', 'comment'])
    .describe('clickthrough = outbound clicks. reaction and comment need period lifetime.'),
  period: z.enum(['90d', 'lifetime']).optional().describe('Default 90d.'),
  limit: z.number().int().min(1).max(50).optional().describe('Results to return. Default 10.'),
  max_pins: z.number().int().min(1).max(2500).optional().describe('Pins to scan. Default 1000.'),
};

/** Collects list pages until the end, `max` items, the time budget, or an error after page one. */
async function scan(client, path, query, max, deadline) {
  const items = [];
  const seen = new Set();
  let bookmark;
  let stopped;
  do {
    if (items.length && Date.now() >= deadline) {
      stopped = 'Time limit reached.';
      break;
    }
    let page;
    try {
      page = await client.request('GET', path, {
        query: { ...query, bookmark, page_size: Math.min(PAGE, max - items.length) },
      });
    } catch (error) {
      if (!items.length) throw error;
      stopped = error.message;
      break;
    }
    items.push(...(page.items ?? []));
    bookmark = page.bookmark || undefined;
    if (bookmark && seen.has(bookmark)) {
      stopped = 'Pinterest repeated a page.';
      break;
    }
    seen.add(bookmark);
  } while (bookmark && items.length < max);
  if (bookmark && !stopped) stopped = 'max_pins reached.';
  return { items, stopped };
}

async function scoredPins(client, path, { metric, period = '90d', max_pins = 1000 }, deadline) {
  const { items, stopped } = await scan(client, path, { pin_metrics: true }, max_pins, deadline);
  const metricsOf = (pin) => pin.pin_metrics?.[PERIODS[period]] ?? {};
  const scored = items
    .map((pin) => ({ pin, value: metricsOf(pin)[metric] }))
    .filter(({ value }) => typeof value === 'number');
  const summary = {
    metric,
    period,
    pins_scanned: items.length,
    pins_with_metric: scored.length,
    complete: !stopped,
    ...(stopped ? { stopped } : {}),
  };
  if (items.length && !scored.length) {
    const available = [...new Set(items.flatMap((pin) => Object.keys(metricsOf(pin))))];
    summary.note = available.length
      ? 'No scanned Pin reports this metric. Available: ' + available.join(', ') + '.'
      : 'Pinterest returned no metrics for this period.';
  }
  return { scored, summary };
}
const top = (rows, limit = 10) => rows.sort((a, b) => b.value - a.value).slice(0, limit);

async function rankPins(client, args) {
  const path = args.board_id ? `/boards/${args.board_id}/pins` : '/pins';
  const { scored, summary } = await scoredPins(client, path, args, Date.now() + TIME_BUDGET_MS);
  const pins = top(scored, args.limit).map(({ pin, value }) => {
    const { id: pinId, title, description, link, board_id, created_at, media } = compactPin(pin);
    return {
      id: pinId,
      value,
      title: title ?? description?.slice(0, 100),
      link,
      board_id,
      created_at,
      image_url: media?.image_url,
    };
  });
  return { ...summary, pins };
}

async function rankBoards(client, args) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const { scored, summary } = await scoredPins(client, '/pins', args, deadline);
  const totals = new Map();
  for (const { pin, value } of scored) {
    const row = totals.get(pin.board_id) ?? { board_id: pin.board_id, value: 0, pins: 0 };
    row.value += value;
    row.pins++;
    totals.set(pin.board_id, row);
  }
  const boards = top([...totals.values()], args.limit);
  let names = new Map();
  if (boards.length && Date.now() < deadline) {
    // Names are a convenience: a failure here must not lose the ranking.
    const { items } = await scan(client, '/boards', {}, 1000, deadline).catch(() => ({
      items: [],
    }));
    names = new Map(items.map((board) => [board.id, board.name]));
  }
  return {
    ...summary,
    boards: boards.map((row) => ({
      ...row,
      name: names.get(row.board_id),
      average: Math.round((row.value / row.pins) * 100) / 100,
    })),
  };
}

const summaryTool = (name, description, query, run) => ({
  name,
  description,
  run,
  query,
  method: 'GET',
  pathParams: {},
  body: {},
});
const partial = ' Pages through your Pins itself. If complete is false, the ranking is partial.';
export const summaryOperations = [
  summaryTool(
    'rank_pins',
    'Rank your Pins by one metric, across all boards or on one board.' + partial,
    { ...rankInput, board_id: id.optional() },
    rankPins,
  ),
  summaryTool(
    'rank_boards',
    'Rank your boards by the total of one metric over your own Pins.' + partial,
    rankInput,
    rankBoards,
  ),
];
