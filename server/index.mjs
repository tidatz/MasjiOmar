import { createApp } from './app.mjs';
import { loadEnvironment, serverConfiguration } from './environment.mjs';

loadEnvironment();
let app;
try {
  const configuration = serverConfiguration();
  app = createApp(configuration);
  app.server.on('error', error => { console.error(`MasjiOmar startup failed (${error.code || error.name}).`); process.exitCode = 1; app.close(); });
  app.server.listen(configuration.port, configuration.host, () => {
    console.log(`MasjiOmar listening on ${configuration.host}:${configuration.port}`);
    console.log(configuration.publicOrigin ? `Website: ${configuration.publicOrigin} | Administrator: ${configuration.publicOrigin}/supadmin` : `Local website: http://localhost:${configuration.port} | Administrator: /supadmin`);
    if (app.db.prepare('SELECT COUNT(*) AS count FROM admins').get().count === 0) console.log('No administrator exists. Run npm run setup from a trusted terminal to create the first account.');
  });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await app.close();
    process.exitCode = 0;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  console.error(`MasjiOmar could not start: ${error.message}`);
  if (app) await app.close();
  process.exitCode = 1;
}
