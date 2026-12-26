// Input schemas shared by several Pinterest operations.
import { z } from 'zod';

export const id = z.string().regex(/^[0-9]{1,40}$/);
export const bookmark = z.string().min(1).max(8192).describe('From the previous page.');
// A short pattern for the published schema; the refinement still rejects impossible dates.
const date = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine((v) => z.iso.date().safeParse(v).success, 'Not a real date.')
  .describe('UTC, YYYY-MM-DD');
export const page = {
  bookmark: bookmark.optional(),
  page_size: z.number().int().min(1).max(250).optional(),
};
export const dateRange = { start_date: date, end_date: date };
export const appTypes = z.enum(['ALL', 'MOBILE', 'TABLET', 'WEB']);
export const audienceFilters = {
  from_claimed_content: z.enum(['OTHER', 'CLAIMED', 'BOTH']).optional(),
  pin_format: z
    .enum([
      'ALL',
      'ORGANIC_IMAGE',
      'ORGANIC_PRODUCT',
      'ORGANIC_VIDEO',
      'ADS_STANDARD',
      'ADS_PRODUCT',
      'ADS_VIDEO',
      'ADS_IDEA',
    ])
    .optional(),
  app_types: appTypes.optional(),
  content_type: z.enum(['ALL', 'PAID', 'ORGANIC']).optional(),
  source: z.enum(['ALL', 'YOUR_PINS', 'OTHER_PINS']).optional(),
};
export const topPinLimits = {
  num_of_pins: z.number().int().min(1).max(50).optional(),
  created_in_last_n_days: z.literal(30).optional(),
};
export const accountMetrics = z
  .array(
    z.enum([
      'ENGAGEMENT',
      'ENGAGEMENT_RATE',
      'IMPRESSION',
      'OUTBOUND_CLICK',
      'OUTBOUND_CLICK_RATE',
      'PIN_CLICK',
      'PIN_CLICK_RATE',
      'SAVE',
      'SAVE_RATE',
    ]),
  )
  .min(1)
  .max(100);
export const pinMetrics = z
  .array(
    z.enum([
      'IMPRESSION',
      'OUTBOUND_CLICK',
      'PIN_CLICK',
      'SAVE',
      'SAVE_RATE',
      'TOTAL_COMMENTS',
      'TOTAL_REACTIONS',
      'USER_FOLLOW',
      'PROFILE_VISIT',
      'VIDEO_MRC_VIEW',
      'VIDEO_10S_VIEW',
      'QUARTILE_95_PERCENT_VIEW',
      'VIDEO_V50_WATCH_TIME',
      'VIDEO_START',
      'VIDEO_AVG_WATCH_TIME',
    ]),
  )
  .min(1)
  .max(100);
export const creativeTypes = z
  .array(
    z.enum([
      'REGULAR',
      'VIDEO',
      'SHOPPING',
      'CAROUSEL',
      'MAX_VIDEO',
      'SHOP_THE_PIN',
      'COLLECTION',
      'IDEA',
      'SHOWCASE',
      'QUIZ',
      'COLLAGE',
      'MAX_WIDTH_REGULAR_COLLECTION',
      'MAX_WIDTH_VIDEO_COLLECTION',
      'APP',
      'CTV_VIDEO',
      'SEARCH_TEXT_AD',
    ]),
  )
  .min(1)
  .max(100);
export const trendRegion = z.enum([
  'US',
  'CA',
  'DE',
  'FR',
  'ES',
  'IT',
  'DE+AT+CH',
  'GB+IE',
  'IT+ES+PT+GR+MT',
  'PL+RO+HU+SK+CZ',
  'SE+DK+FI+NO',
  'NL+BE+LU',
  'AR',
  'BR',
  'CO',
  'MX',
  'MX+AR+CO+CL',
  'AU+NZ',
  'MY',
  'PH',
  'TH',
  'EG',
  'CR+DO+EC+GT+PE',
  'CY+CZ+GR+HU+MT+PL+RO+SK',
  'TR',
  'KR',
  'AE+KW+QA+OM+BH+EG+IQ+DZ',
  'IL+NG+PK+ZA+TR+MA',
]);
export const trendInterests = z
  .array(
    z.enum([
      'animals',
      'architecture',
      'art',
      'beauty',
      'childrens_fashion',
      'design',
      'diy_and_crafts',
      'education',
      'electronics',
      'entertainment',
      'event_planning',
      'finance',
      'food_and_drinks',
      'gardening',
      'health',
      'home_decor',
      'mens_fashion',
      'parenting',
      'quotes',
      'sport',
      'travel',
      'vehicles',
      'wedding',
      'womens_fashion',
    ]),
  )
  .min(1)
  .max(100);
