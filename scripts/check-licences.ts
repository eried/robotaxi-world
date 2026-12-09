// Fails if any file in /assets lacks a row in CREDITS.md.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p.replace(/\\/g, '/')];
  });
}
const credits = readFileSync('CREDITS.md', 'utf8');
const rows = new Set(
  credits.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|')[1]?.trim()).filter(Boolean),
);
const files = walk('assets');
const missing = files.filter((f) => !rows.has(f));
for (const f of files) console.log(`${missing.includes(f) ? 'MISSING' : 'ok     '} ${f}`);
if (missing.length) {
  console.error(`\n${missing.length} asset(s) without a CREDITS.md row.`);
  process.exit(1);
}
console.log(`\nAll ${files.length} assets credited.`);
