import { registerTools } from '../../src/tools.mjs';

export const flags = { PINTEREST_ENABLE_WRITES: '1', PINTEREST_ENABLE_DELETES: '1' };
export const DATE = { start_date: '2026-10-01', end_date: '2026-10-02' };
export const board = { board_id: '123' },
  section = { ...board, section_id: '456' },
  pin = { pin_id: '789' };
export function setup(
  env = {},
  response = () => Response.json({ id: '123', bookmark: 'next:abc+/=' }),
) {
  const handlers = {},
    calls = [];
  const fetchImpl = async (url, opt) => {
    calls.push({ url: new URL(url), opt });
    return response(url, opt, calls.length);
  };
  registerTools(
    {
      registerTool(name, info, handler) {
        handlers[name] = { info, handler };
      },
    },
    { env, fetchImpl, getAccessToken: async () => 'FAKE_TEST_TOKEN' },
  );
  const call = (name, input) => handlers['pinterest_' + name].handler(input);
  return { call, calls, handlers, env };
}
