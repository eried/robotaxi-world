// Runs vitest from a working directory with an uppercase drive letter. On Windows, d:\ and D:\ load two copies of
// vitest and every describe() fails with "reading 'config'". Elsewhere this is just `vitest run`.
import { spawnSync } from 'node:child_process';
const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const r = spawnSync('npx', ['vitest', 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
