// Trims Pinterest responses to the fields an agent normally needs. Unknown fields are kept.
const without = (value, keys) =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([k, v]) => !keys.includes(k) && v !== null && v !== undefined && v !== '',
    ),
  );
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const imageUrl = (media) =>
  (media.images?.['600x'] ?? Object.values(media.images ?? {}).at(-1))?.url ??
  media.cover_image_url ??
  undefined;
function compactMedia(media) {
  const { media_type, duration, items } = media;
  const carousel = items?.map((item) => ({
    ...without({ title: item.title, description: item.description, link: item.link }, []),
    image_url: imageUrl(item),
  }));
  return without({ media_type, image_url: imageUrl(media), duration, items: carousel }, []);
}
export function compactPin(pin) {
  const slim = without(pin, [
    'board_owner',
    'dominant_color',
    'has_been_promoted',
    'is_product',
    'is_removable',
    'is_standard',
  ]);
  if (isObject(pin.media)) slim.media = compactMedia(pin.media);
  if (pin.is_owner === false && pin.board_owner) slim.board_owner = pin.board_owner;
  return slim;
}
const compactBoard = (board) =>
  without(board, ['board_pins_modified_at', 'collaborator_count', 'is_ads_only', 'media']);
const compactTrend = (trend) => without(trend, ['predicted_time_series', 'time_series']);
const compactBusiness = (business) =>
  Object.fromEntries(Object.entries(business).filter(([k]) => !k.startsWith('image_')));

// Daily rows are dropped only where Pinterest also sent totals for the same range.
function withoutDailyRows(value) {
  if (Array.isArray(value)) return value.map(withoutDailyRows);
  if (!isObject(value)) return value;
  const hasTotals = Object.keys(value.summary_metrics ?? {}).length > 0;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => k !== 'daily_metrics' || !hasTotals)
      .map(([k, v]) => [k, withoutDailyRows(v)]),
  );
}

const each = (list, compact) => list.map((item) => (isObject(item) ? compact(item) : item));
/** One object, a bare array, or a page with the list under `key`. */
const shape =
  (compact, key = 'items') =>
  (value) => {
    if (Array.isArray(value)) return each(value, compact);
    if (!isObject(value)) return value;
    if (!Array.isArray(value[key])) return compact(value);
    const page = { ...value, [key]: each(value[key], compact) };
    if (page.bookmark === null) delete page.bookmark;
    return page;
  };
const pins = shape(compactPin);
const boards = shape(compactBoard);

const COMPACTORS = new Map([
  ...['list_pins', 'list_board_pins', 'list_section_pins', 'get_pin', 'search_pins'].map((n) => [
    n,
    pins,
  ]),
  ...['search_partner_pins', 'create_pin', 'update_pin', 'save_pin'].map((n) => [n, pins]),
  ...['list_boards', 'get_board', 'list_followed_boards', 'search_boards'].map((n) => [n, boards]),
  ...['create_board', 'update_board'].map((n) => [n, boards]),
  ...['account_analytics', 'pin_analytics', 'multi_pin_analytics'].map((n) => [
    n,
    withoutDailyRows,
  ]),
  ['trending_keywords', shape(compactTrend, 'trends')],
  ['list_linked_businesses', shape(compactBusiness)],
]);
/** Returns the trimming function for an operation, or undefined if its response is already small. */
export const compactorFor = (name) => COMPACTORS.get(name);
