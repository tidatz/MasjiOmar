// Honor common preview/dev-server flags without changing production startup.
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index++) {
  if (args[index] === '--port') {
    const port = Number(args[++index]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be 1..65535');
    process.env.PORT = String(port);
  } else if (args[index] === '--host') {
    const host = args[++index];
    if (!host || host.startsWith('--')) throw new Error('--host requires a value');
    process.env.HOST = host;
  } else if (args[index] !== '--strictPort') {
    throw new Error(`Unsupported development flag: ${args[index]}`);
  }
}
await import('../server/index.mjs');
