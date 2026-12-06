import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));

export function loadEnvironment() {
  const envFile = resolve(PROJECT_ROOT, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

export function databasePath() {
  return resolve(PROJECT_ROOT, process.env.DATABASE_PATH || process.env.DB_PATH || 'data/masjiomar.sqlite');
}

export function serverConfiguration() {
  const production = process.env.NODE_ENV === 'production';
  const rawOrigin = (process.env.PUBLIC_ORIGIN || '').replace(/\/$/, '');
  let publicOrigin = '';
  if (rawOrigin) {
    try {
      const parsed = new URL(rawOrigin);
      if (parsed.origin !== rawOrigin || !['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
      if (production && parsed.protocol !== 'https:') throw new Error();
      publicOrigin = parsed.origin;
    } catch { throw new Error('PUBLIC_ORIGIN must be a complete origin (for production use HTTPS), for example https://masjidomar.online.'); }
  }
  if (production && !publicOrigin) throw new Error('Set PUBLIC_ORIGIN=https://masjidomar.online before production startup.');
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  return {
    dbPath: databasePath(),
    publicOrigin,
    secureCookies: production || publicOrigin.startsWith('https:'),
    trustProxy: ['1', 'true'].includes(process.env.TRUST_PROXY || ''),
    host: process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    port,
    production
  };
}
