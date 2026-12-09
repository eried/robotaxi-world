// Release gate: checks the built game in dist/ is ready to publish (itch.io or anywhere static).
// Usage: npm run build && npm run release:check
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const DIST = 'dist';
const problems: string[] = [];
const fail = (msg: string) => problems.push(msg);

// itch.io HTML limits: index.html at the root, at most 1000 files, 500 MB in all, 200 MB per file.
const MAX_FILES = 1000, MAX_TOTAL = 500 * 1024 * 1024, MAX_FILE = 200 * 1024 * 1024;

if (!existsSync(join(DIST, 'index.html'))) fail('dist/index.html is missing: run npm run build first');

const files: { path: string; size: number }[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else files.push({ path: relative(DIST, p).replaceAll('\\', '/'), size: st.size });
  }
};
if (existsSync(DIST)) walk(DIST);

const total = files.reduce((n, f) => n + f.size, 0);
if (files.length > MAX_FILES) fail(`${files.length} files (itch.io allows ${MAX_FILES})`);
if (total > MAX_TOTAL) fail(`${(total / 1048576).toFixed(1)} MB in all (itch.io allows 500 MB)`);
for (const f of files) if (f.size > MAX_FILE) fail(`${f.path} is over 200 MB`);

// Paths must be relative: itch.io serves the game from a sub-folder on its own domain.
for (const f of files.filter((f) => f.path.endsWith('.html'))) {
  const html = readFileSync(join(DIST, f.path), 'utf8');
  const abs = [...html.matchAll(/(?:src|href)="(\/[^/"][^"]*)"/g)].map((m) => m[1]);
  if (abs.length) fail(`${f.path} uses absolute paths: ${abs.slice(0, 3).join(', ')}`);
}

// Public credit must be filled in.
const config = readFileSync('src/config.ts', 'utf8');
if (/AUTHOR_HANDLE\s*=\s*'YOUR_HANDLE'/.test(config)) fail('src/config.ts still has AUTHOR_HANDLE = YOUR_HANDLE: set your X handle');

// Nothing private or local should ship.
for (const f of files) {
  if (/(^|\/)(\.env|.*\.map$|.*\.log$)/.test(f.path)) fail(`${f.path} should not ship`);
}

console.log(`dist: ${files.length} files, ${(total / 1048576).toFixed(1)} MB`);
if (problems.length) {
  console.error('Not ready to release:\n' + problems.map((p) => ` - ${p}`).join('\n'));
  process.exit(1);
}
console.log('Ready to release.');
