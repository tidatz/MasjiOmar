import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const file = resolve(import.meta.dirname, '..', '.env.radio');
const secret = () => randomBytes(32).toString('hex');
const content = [
  '# Private Icecast credentials. Never commit or share this file.',
  `ICECAST_SOURCE_PASSWORD=${secret()}`,
  `ICECAST_ADMIN_PASSWORD=${secret()}`,
  `ICECAST_RELAY_PASSWORD=${secret()}`,
  ''
].join('\n');
try {
  await writeFile(file, content, { flag: 'wx', mode: 0o600 });
  console.log('Private .env.radio created. Configure the source encoder using ICECAST_SOURCE_PASSWORD from that file.');
} catch (error) {
  if (error.code === 'EEXIST') { console.error('.env.radio already exists; nothing was overwritten.'); process.exitCode = 1; }
  else throw error;
}
