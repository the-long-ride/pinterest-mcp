// Registers the enabled Pinterest operations as MCP tools and runs their calls.
import { z } from 'zod';
import { isAbsolute } from 'node:path';
import { readOperations } from './catalog-read.mjs';
import { confirm, writeOperations } from './catalog-write.mjs';
import { compactorFor } from './compact.mjs';
import { makePinterestClient, PinterestError, withoutUploadCredentials } from './pinterest.mjs';
import { summaryOperations } from './summaries.mjs';

const operations = [...readOperations, ...summaryOperations, ...writeOperations];
const full = z.boolean().optional().describe('Return all fields.');
const fullName = (o) => 'pinterest_' + o.name;
function allowed(o, env) {
  return (
    o.method === 'GET' ||
    (env.PINTEREST_ENABLE_WRITES === '1' &&
      (o.method !== 'DELETE' || env.PINTEREST_ENABLE_DELETES === '1') &&
      (!o.upload || isAbsolute(env.PINTEREST_MEDIA_DIR || '')))
  );
}
export const listToolNames = (env = process.env) =>
  operations.filter((o) => allowed(o, env)).map(fullName);
export function toolCounts(env = process.env) {
  const enabled = operations.filter((o) => allowed(o, env));
  return {
    total: enabled.length,
    read: enabled.filter((o) => o.method === 'GET').length,
    write: enabled.filter((o) => o.method !== 'GET' && o.method !== 'DELETE').length,
    delete: enabled.filter((o) => o.method === 'DELETE').length,
  };
}
const pick = (obj, shape) =>
  Object.fromEntries(
    Object.keys(shape)
      .filter((k) => obj[k] !== undefined)
      .map((k) => [k, obj[k]]),
  );
const textResult = (content, isError = false) => ({
  ...(isError ? { isError: true } : {}),
  content: [
    {
      type: 'text',
      text: typeof content === 'string' ? content : JSON.stringify(content),
    },
  ],
});

export function registerTools(
  server,
  { getAccessToken, fetchImpl = globalThis.fetch, env = process.env },
) {
  const client = makePinterestClient({ getAccessToken, fetchImpl, env });
  for (const o of operations.filter((op) => allowed(op, env))) {
    const isDelete = o.method === 'DELETE';
    const compact = compactorFor(o.name);
    const shape = {
      ...o.pathParams,
      ...o.query,
      ...o.body,
      ...o.extraShape,
      ...(isDelete ? { confirm } : {}),
      ...(compact && o.method === 'GET' ? { full } : {}),
    };
    const parse = z.strictObject(shape);
    server.registerTool(
      fullName(o),
      {
        description: o.description,
        inputSchema: parse,
        annotations: {
          readOnlyHint: o.method === 'GET',
          destructiveHint: isDelete || o.method === 'PATCH',
          openWorldHint: true,
        },
      },
      async (input = {}) => {
        if (!allowed(o, env))
          return textResult('This operation is disabled by the local server settings.', true);
        const parsed = parse.safeParse(input);
        if (!parsed.success) return textResult('Arguments do not match the tool schema.', true);
        const args = parsed.data;
        if (args.start_date && args.end_date && args.start_date > args.end_date)
          return textResult('start_date cannot be later than end_date.', true);
        const body = pick(args, o.body);
        if (o.method === 'PATCH' && !Object.keys(body).length)
          return textResult('Supply at least one field to update.', true);
        try {
          if (o.run) return textResult(await o.run(client, args));
          const path = o.path.replace(/\{([^}]+)\}/g, (_, k) => encodeURIComponent(args[k]));
          const result = o.upload
            ? await client.uploadVideo(args.filename)
            : await client.request(o.method, path, {
                query: pick(args, o.query),
                repeatKeys: o.repeatKeys,
                body: Object.keys(body).length || o.emptyBody ? body : undefined,
              });
          const safe = withoutUploadCredentials(result);
          return textResult(compact && !args.full ? compact(safe) : safe);
        } catch (err) {
          return textResult(
            err instanceof PinterestError ? err.message : 'Pinterest operation failed.',
            true,
          );
        }
      },
    );
  }
  return toolCounts(env);
}
