import { readdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..');
let checked = 0;
for (const dir of ['server', 'public', 'scripts', 'tests']) {
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(m?js)$/.test(entry.name)) continue;
    const file = join(root, dir, entry.name);
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) { process.stderr.write(result.stderr); process.exit(1); }
    checked++;
  }
}
for (const name of ['index.html', 'supadmin.html']) {
  const source = await readFile(join(root, 'public', name), 'utf8');
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  if (ids.length !== new Set(ids).size) throw new Error(`Duplicate element ID in ${name}`);
  if (/<script\b[^>]*>(?!\s*<\/script>)[\s\S]*?<\/script>/i.test(source)) throw new Error(`Unexpected inline script in ${name}`);
}
console.log(`Syntax OK: ${checked} JavaScript modules. HTML IDs and external script references OK.`);
