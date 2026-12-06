import { getDatabase } from '@netlify/database';
import { createNetlifyHandler } from '../../server/netlify/handler.mjs';

let connection;
let cachedHandler;
let cachedOriginKey;
let cachedSetupToken;

function environment(name) {
  return (typeof Netlify !== 'undefined' && Netlify.env?.get(name)) || process.env[name] || '';
}

function storage() {
  if (!connection) {
    connection = getDatabase();
    // Both pg and Neon's serverless driver read these defaults when opening a client.
    connection.pool.options.query_timeout = 15000;
    connection.pool.options.connectionTimeoutMillis = 15000;
  }
  return {
    query(text, values = []) {
      return connection.pool.query({ text, values, query_timeout: 15000 });
    },
    async transaction(operation) {
      const client = await connection.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL statement_timeout = '15s'");
        const result = await operation({ query: (text, values = []) => client.query(text, values) });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original failure. */ }
        throw error;
      } finally {
        client.release();
      }
    }
  };
}

function trustedOrigins(context) {
  const values = [context.site?.url, environment('URL'), environment('PUBLIC_ORIGIN')];
  const name = context.site?.name || environment('SITE_NAME');
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name || '')) {
    values.push(`https://${name}.netlify.app`);
    if (/^[a-f0-9]{24}$/.test(context.deploy?.id || '')) values.push(`https://${context.deploy.id}--${name}.netlify.app`);
  }
  const origins = values.flatMap(value => {
    if (typeof value !== 'string' || !value) return [];
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? [url.origin] : [];
    } catch { return []; }
  });
  return [...new Set(origins)];
}

export default async function api(request, context) {
  try {
    const allowedOrigins = trustedOrigins(context);
    const originKey = allowedOrigins.slice().sort().join('\n');
    const setupToken = environment('MASJIOMAR_SETUP_TOKEN');
    if (!cachedHandler || cachedOriginKey !== originKey || cachedSetupToken !== setupToken) {
      cachedHandler = createNetlifyHandler({ database: storage(), allowedOrigins, setupToken, secureCookies: true });
      cachedOriginKey = originKey;
      cachedSetupToken = setupToken;
    }
    return await cachedHandler(request, context);
  } catch (error) {
    // Do not put connection strings, request bodies or authentication values in logs.
    console.error('MasjiOmar database initialization unavailable', { name: error?.name, requestId: context.requestId });
    return Response.json({ error: {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Huduma haijapatikana kwa sasa. Tafadhali jaribu tena baada ya muda mfupi.'
    } }, { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Retry-After': '30' } });
  }
}

export const config = { path: '/api/*' };
