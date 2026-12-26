// Selected organic operations from Pinterest's official API v5.32.0. See THIRD_PARTY_NOTICES.
import { z } from 'zod';
import { id } from './catalog-schemas.mjs';

export const writeOperations = [];
// Only named fields are forwarded. No caller-supplied URL, API route, HTTP verb or auth header.
const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((v) => {
    const u = new URL(v);
    return !u.username && !u.password;
  }, 'HTTPS URL must not include credentials.');
const title = z.string().max(100),
  description = z.string().max(800),
  alt = z.string().max(500);
const boardName = z.string().trim().min(1).max(180);
const boardPrivacy = z.enum(['PUBLIC', 'SECRET']);
const contentType = z.enum(['image/jpeg', 'image/png']);
const b64 = z
  .string()
  .min(4)
  .max(900000)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/)
  .refine((s) => s.length % 4 === 0, 'Use padded base64, without a data URI.');
const ai = z.strictObject({
  values: z.array(z.enum(['AI_MODIFIED', 'SYNTHETIC_PERFORMER'])).max(2),
});
const slot = {
  title: title.optional(),
  description: description.optional(),
  link: httpsUrl.optional(),
};
const source = z.discriminatedUnion('source_type', [
  z.strictObject({ source_type: z.literal('image_url'), url: httpsUrl }),
  z.strictObject({
    source_type: z.literal('image_base64'),
    content_type: contentType,
    data: b64,
  }),
  z.strictObject({
    source_type: z.literal('multiple_image_urls'),
    items: z
      .array(z.strictObject({ url: httpsUrl, ...slot }))
      .min(2)
      .max(5),
  }),
  z.strictObject({
    source_type: z.literal('multiple_image_base64'),
    items: z
      .array(z.strictObject({ content_type: contentType, data: b64, ...slot }))
      .min(2)
      .max(5),
  }),
  z.strictObject({
    source_type: z.literal('video_id'),
    media_id: id,
    cover_image_url: httpsUrl.optional(),
    cover_image_key_frame_time: z.number().int().min(0).optional(),
  }),
]);
const pinFields = {
  ...slot,
  alt_text: alt.optional(),
  board_section_id: id.optional(),
  ai_disclosures: ai.optional(),
};
const pinPath = { pin_id: id },
  boardPath = { board_id: id },
  sectionPath = { board_id: id, section_id: id };
export const confirm = z
  .literal(true)
  .describe('Set true only after confirming permanent deletion of this exact target.');
function write(name, method, path, description, pathParams, body, extra = {}) {
  writeOperations.push({
    name,
    method,
    path,
    description,
    pathParams,
    query: {},
    body,
    ...extra,
  });
}
write(
  'create_board',
  'POST',
  '/boards',
  'Create an organic board. Set privacy explicitly for secret boards.',
  {},
  {
    name: boardName,
    description: z.string().max(2000).optional(),
    privacy: boardPrivacy.optional(),
  },
);
write(
  'update_board',
  'PATCH',
  '/boards/{board_id}',
  'Edit a board’s name, description or privacy.',
  boardPath,
  {
    name: boardName.optional(),
    description: z.string().max(2000).nullable().optional(),
    privacy: boardPrivacy.optional(),
  },
);
write(
  'delete_board',
  'DELETE',
  '/boards/{board_id}',
  'Delete the named board AND its Pins. Confirm the exact board_id; do not rely on recovery.',
  boardPath,
  {},
);
write(
  'create_section',
  'POST',
  '/boards/{board_id}/sections',
  'Create a named section on a board.',
  boardPath,
  { name: boardName },
);
write(
  'update_section',
  'PATCH',
  '/boards/{board_id}/sections/{section_id}',
  'Rename a board section.',
  sectionPath,
  { name: boardName },
);
write(
  'delete_section',
  'DELETE',
  '/boards/{board_id}/sections/{section_id}',
  'Permanently delete one board section. Confirm first.',
  sectionPath,
  {},
);
write(
  'create_pin',
  'POST',
  '/pins',
  'Create an original Pin on a board, optionally in a section. Use save_pin for an existing Pinterest Pin. Pin creation may publish content.',
  {},
  {
    ...pinFields,
    board_id: id,
    dominant_color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .optional(),
    media_source: source,
  },
);
write(
  'update_pin',
  'PATCH',
  '/pins/{pin_id}',
  'Edit a Pin you own, including moving it by board_id. Pinterest marks this endpoint beta. Pass null to clear supported fields.',
  pinPath,
  {
    ...pinFields,
    title: title.nullable().optional(),
    description: description.nullable().optional(),
    alt_text: alt.nullable().optional(),
    link: httpsUrl.nullable().optional(),
    board_section_id: id.nullable().optional(),
    board_id: id.optional(),
    carousel_slots: z.array(z.strictObject(slot)).min(1).max(5).optional(),
  },
);
write(
  'save_pin',
  'POST',
  '/pins/{pin_id}/save',
  'Save an existing Pinterest Pin to a destination board or section.',
  pinPath,
  { board_id: id, board_section_id: id.optional() },
);
write(
  'delete_pin',
  'DELETE',
  '/pins/{pin_id}',
  'Permanently delete a Pin; it cannot be recovered. Confirm the exact pin_id first.',
  pinPath,
  {},
);
write(
  'follow_user',
  'POST',
  '/user_account/following/{username}',
  'Follow a Pinterest user (requires user_accounts:write).',
  { username: z.string().regex(/^(?![0-9]+$)[A-Za-z0-9_]{1,40}$/) },
  {},
  { emptyBody: true },
);
write(
  'upload_video',
  'POST',
  '/media',
  'Upload an MP4 (up to 32 MiB) from the operator’s configured export folder. This does not create or publish a Pin. Returns a media ID for processing status.',
  {},
  {},
  { upload: true, extraShape: { filename: z.string().min(1).max(120) } },
);
