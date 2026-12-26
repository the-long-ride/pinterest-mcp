// package.json is the only place the version is written.
import { createRequire } from 'node:module';

export const { version } = createRequire(import.meta.url)('../package.json');
