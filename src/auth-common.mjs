// Messages are written here and never include secrets, paths or upstream bodies,
// so the CLI and MCP tools may show them. Any other error must stay generic.
export class AuthError extends Error {}

export const clean = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 8192 &&
  !/[\s\u0000-\u001f\u007f]/u.test(value);
