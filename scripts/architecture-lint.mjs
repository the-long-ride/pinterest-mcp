// Enforces the import rules documented in docs/architecture-rules.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { init, parse } from 'es-module-lexer';

// Every shipped module and the only local modules it may import.
const ALLOWED = {
  'bin/pinterest-mcp.mjs': ['src/auth.mjs', 'src/server.mjs', 'src/version.mjs'],
  'src/auth-common.mjs': [],
  'src/auth.mjs': ['src/auth-common.mjs', 'src/credential-store.mjs', 'src/oauth-callback.mjs'],
  'src/catalog-read.mjs': ['src/catalog-schemas.mjs'],
  'src/catalog-schemas.mjs': [],
  'src/catalog-write.mjs': ['src/catalog-schemas.mjs'],
  'src/compact.mjs': [],
  'src/credential-store.mjs': ['src/auth-common.mjs'],
  'src/oauth-callback.mjs': ['src/auth-common.mjs'],
  'src/pinterest.mjs': ['src/auth-common.mjs'],
  'src/server.mjs': ['src/auth.mjs', 'src/tools.mjs', 'src/version.mjs'],
  'src/tools.mjs': [
    'src/catalog-read.mjs',
    'src/catalog-write.mjs',
    'src/compact.mjs',
    'src/pinterest.mjs',
    'src/summaries.mjs',
  ],
  'src/summaries.mjs': ['src/catalog-schemas.mjs', 'src/compact.mjs'],
  'src/version.mjs': [],
};

await init;
const problems = [];
const found = ['bin', 'src']
  .filter((dir) => existsSync(dir))
  .flatMap((dir) =>
    readdirSync(dir, { recursive: true }).map((f) => path.posix.join(dir, f.replaceAll('\\', '/'))),
  )
  .filter((file) => file.endsWith('.mjs'));

for (const file of Object.keys(ALLOWED)) {
  if (!found.includes(file)) problems.push(`ARCH-002 ${file}: listed module is missing`);
}
for (const file of found) {
  if (!ALLOWED[file]) {
    problems.push(`ARCH-002 ${file}: new module; add it to ALLOWED and docs/architecture-rules.md`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  for (const { type, specifier, importStart: start } of parse(text)[0]) {
    if (type === 'import-meta') continue;
    const at = `${file}:${text.slice(0, start).split('\n').length}`;
    if (specifier === undefined) problems.push(`ARCH-001 ${at}: computed import cannot be checked`);
    else if (specifier.startsWith('.')) {
      const target = path.posix.join(path.posix.dirname(file), specifier);
      if (!ALLOWED[file].includes(target))
        problems.push(`ARCH-001 ${at}: must not import ${target}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`lint:architecture ok (${found.length} modules)`);
