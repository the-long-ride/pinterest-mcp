// Selected organic operations from Pinterest's official API v5.32.0. See THIRD_PARTY_NOTICES.
import { z } from 'zod';
import {
  accountMetrics,
  appTypes,
  audienceFilters,
  bookmark,
  creativeTypes,
  dateRange,
  id,
  page,
  pinMetrics,
  topPinLimits,
  trendInterests,
  trendRegion,
} from './catalog-schemas.mjs';

export const readOperations = [];
function read(name, path, description, pathParams, query, repeatKeys = []) {
  readOperations.push({
    name,
    method: 'GET',
    path,
    description,
    pathParams,
    query,
    repeatKeys,
    body: {},
  });
}
read('get_profile', '/user_account', 'Read the authorized Pinterest account profile.', {}, {});
read(
  'account_analytics',
  '/user_account/analytics',
  'Account metric totals for a date range, up to 90 days back. Use full for daily numbers.',
  {},
  {
    ...dateRange,
    ...audienceFilters,
    metric_types: accountMetrics.optional(),
    split_field: z
      .enum(['NO_SPLIT', 'APP_TYPE', 'OWNED_CONTENT', 'SOURCE', 'PIN_FORMAT'])
      .optional(),
  },
);
read(
  'top_pins',
  '/user_account/analytics/top_pins',
  'Top Pins by metric in a date range, up to 90 days back.',
  {},
  {
    ...dateRange,
    sort_by: z.enum(['ENGAGEMENT', 'SAVE', 'IMPRESSION', 'OUTBOUND_CLICK', 'PIN_CLICK']),
    ...audienceFilters,
    metric_types: accountMetrics.optional(),
    ...topPinLimits,
  },
);
read(
  'top_video_pins',
  '/user_account/analytics/top_video_pins',
  'Top video Pins by metric in a date range, up to 90 days back.',
  {},
  {
    ...dateRange,
    sort_by: z.enum([
      'SAVE',
      'IMPRESSION',
      'OUTBOUND_CLICK',
      'VIDEO_MRC_VIEW',
      'VIDEO_AVG_WATCH_TIME',
      'VIDEO_V50_WATCH_TIME',
      'QUARTILE_95_PERCENT_VIEW',
      'VIDEO_10S_VIEW',
      'VIDEO_START',
    ]),
    ...audienceFilters,
    metric_types: z
      .array(
        z.enum([
          'IMPRESSION',
          'SAVE',
          'VIDEO_MRC_VIEW',
          'VIDEO_AVG_WATCH_TIME',
          'VIDEO_V50_WATCH_TIME',
          'QUARTILE_95_PERCENT_VIEW',
          'VIDEO_10S_VIEW',
          'VIDEO_START',
          'OUTBOUND_CLICK',
        ]),
      )
      .min(1)
      .max(100)
      .optional(),
    ...topPinLimits,
  },
);
read(
  'list_followers',
  '/user_account/followers',
  'List followers, one page at a time.',
  {},
  {
    ...page,
  },
);
read(
  'list_following',
  '/user_account/following',
  'List accounts the authorized account follows.',
  {},
  {
    explicit_following: z.boolean().optional(),
    feed_type: z.enum(['ALL', 'RANKED', 'CREATOR_ONLY', 'RANKED_CREATOR_ONLY']).optional(),
    ...page,
  },
);
read(
  'list_followed_boards',
  '/user_account/following/boards',
  'List boards the authorized account follows.',
  {},
  {
    explicit_following: z.boolean().optional(),
    ...page,
  },
);
read(
  'list_linked_businesses',
  '/user_account/businesses',
  'List linked business accounts (where enabled).',
  {},
  {},
);
read(
  'list_websites',
  '/user_account/websites',
  'List the authorized account’s claimed websites.',
  {},
  {
    ...page,
  },
);
read(
  'list_boards',
  '/boards',
  'List accessible boards; use the returned bookmark for the next page.',
  {},
  {
    privacy: z.enum(['ALL', 'PUBLIC', 'PROTECTED', 'SECRET', 'PUBLIC_AND_SECRET']).optional(),
    ...page,
  },
);
read('get_board', '/boards/{board_id}', 'Read one board by its ID.', { board_id: id }, {});
read(
  'list_board_pins',
  '/boards/{board_id}/pins',
  'List Pins on a board.',
  { board_id: id },
  {
    creative_types: creativeTypes.optional(),
    pin_metrics: z.boolean().optional(),
    ...page,
  },
  ['creative_types'],
);
read(
  'list_sections',
  '/boards/{board_id}/sections',
  'List sections on a board.',
  { board_id: id },
  {
    ...page,
  },
);
read(
  'list_section_pins',
  '/boards/{board_id}/sections/{section_id}/pins',
  'List Pins inside one board section.',
  { board_id: id, section_id: id },
  {
    ...page,
  },
);
read(
  'list_pins',
  '/pins',
  'List Pins for this account, one page per call.',
  {},
  {
    pin_filter: z.enum(['exclude_native', 'exclude_repins', 'has_been_promoted']).optional(),
    pin_metrics: z.boolean().optional(),
    include_protected_pins: z.boolean().optional(),
    pin_type: z.enum(['PRIVATE']).optional(),
    creative_types: creativeTypes.optional(),
    domain: z.string().min(1).max(2048).optional(),
    domains: z.array(z.string().min(1).max(2048)).min(1).max(100).optional(),
    ...page,
  },
  ['creative_types', 'domains'],
);
read(
  'get_pin',
  '/pins/{pin_id}',
  'Get a Pin by ID, optionally including reported metrics.',
  { pin_id: id },
  { pin_metrics: z.boolean().optional() },
);
read(
  'pin_analytics',
  '/pins/{pin_id}/analytics',
  'Metric totals for one Pin, up to 90 days back. Use full for daily numbers.',
  { pin_id: id },
  {
    ...dateRange,
    app_types: appTypes.optional(),
    metric_types: pinMetrics,
    split_field: z.enum(['NO_SPLIT', 'APP_TYPE']).optional(),
  },
);
read(
  'multi_pin_analytics',
  '/pins/analytics',
  'Metric totals for up to 100 Pins, up to 90 days back. Beta: many apps have no access.',
  {},
  {
    pin_ids: z.array(id).min(1).max(100),
    ...dateRange,
    app_types: appTypes.optional(),
    metric_types: pinMetrics,
  },
  ['pin_ids'],
);
read(
  'list_media',
  '/media',
  'List media registrations, not their short-lived upload credentials.',
  {},
  {
    ...page,
  },
);
read(
  'get_media',
  '/media/{media_id}',
  'Check the status of a registered upload. Wait for succeeded before using its ID for a Pin.',
  { media_id: id },
  {},
);
read(
  'search_boards',
  '/search/boards',
  'Search this account’s boards (boards:read and boards:read_secret). Not a global board crawler.',
  {},
  {
    query: z.string().min(1).max(2048).optional(),
    ...page,
  },
);
read(
  'search_pins',
  '/search/pins',
  'Search Pins belonging to this account, not all of Pinterest. Requires boards:read, boards:read_secret, pins:read and pins:read_secret.',
  {},
  { query: z.string().min(1).max(2048), bookmark: bookmark.optional() },
);
read(
  'search_partner_pins',
  '/search/partner/pins',
  'Search partner Pins. Restricted beta, six supported countries only; not a fallback if access is denied.',
  {},
  {
    term: z.string().min(1).max(2048),
    country_code: z.enum(['AU', 'CA', 'GB', 'IE', 'NZ', 'US']),
    bookmark: bookmark.optional(),
    locale: z.string().min(1).max(2048).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  },
);
read(
  'trending_keywords',
  '/trends/keywords/{region}/top/{trend_type}',
  'Trending keywords by region. Use full for the weekly history.',
  {
    region: trendRegion,
    trend_type: z.enum(['growing', 'monthly', 'yearly', 'seasonal']),
  },
  {
    interests: trendInterests.optional(),
    genders: z
      .array(z.enum(['male', 'female', 'unknown']))
      .min(1)
      .max(100)
      .optional(),
    ages: z
      .array(z.enum(['18-24', '25-34', '35-44', '45-49', '50-54', '55-64', '65+']))
      .min(1)
      .max(100)
      .optional(),
    include_keywords: z.array(z.string().min(1).max(100)).min(1).max(50).optional(),
    normalize_against_group: z.boolean().optional(),
    limit: z.number().int().min(1).max(50).optional(),
    include_demographics: z.boolean().optional(),
  },
  ['interests', 'genders', 'ages', 'include_keywords'],
);
