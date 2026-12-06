import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const result = await build({
  absWorkingDir: root,
  entryPoints: ['netlify/functions/api.mjs'],
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  external: ['@netlify/database'],
  write: false,
  metafile: true,
  logLevel: 'warning'
});

const forbidden = ['server/database.mjs', 'server/app.mjs', 'server/auth.mjs'];
for (const path of Object.keys(result.metafile.inputs)) {
  if (forbidden.includes(path)) throw new Error(`The Netlify function must not include the SQLite server: ${path}`);
}
for (const output of result.outputFiles) {
  if (/node:sqlite|DatabaseSync/.test(output.text)) throw new Error('SQLite cannot be bundled into the Netlify function.');
}
for (const path of ['public/index.html', 'public/supadmin.html', 'public/assets/logo.webp', 'netlify.toml']) {
  await readFile(resolve(root, path));
}
console.log('Netlify build ready: public website, Super Admin and PostgreSQL API verified.');
