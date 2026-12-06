import { readdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..');
let checked = 0;
async function checkDirectory(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) { await checkDirectory(file); continue; }
    if (!entry.isFile() || !/\.(m?js)$/.test(entry.name)) continue;
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) { process.stderr.write(result.stderr); process.exit(1); }
    checked++;
  }
}
for (const dir of ['server', 'public', 'scripts', 'tests', 'netlify']) await checkDirectory(join(root, dir));
for (const name of ['index.html', 'supadmin.html']) {
  const source = await readFile(join(root, 'public', name), 'utf8');
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  if (ids.length !== new Set(ids).size) throw new Error(`Duplicate element ID in ${name}`);
  if (/<script\b[^>]*>(?!\s*<\/script>)[\s\S]*?<\/script>/i.test(source)) throw new Error(`Unexpected inline script in ${name}`);
}
console.log(`Syntax OK: ${checked} JavaScript modules. HTML IDs and external script references OK.`);
