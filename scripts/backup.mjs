import { backup } from 'node:sqlite';
import { mkdirSync, existsSync, openSync, closeSync, chmodSync, unlinkSync } from 'node:fs';
import { resolve, dirname, sep } from 'node:path';
import { openDatabase } from '../server/database.mjs';
import { loadEnvironment, databasePath, PROJECT_ROOT } from '../server/environment.mjs';

loadEnvironment();
let db, destination, reserved = false;
try {
  if (!existsSync(databasePath())) throw new Error('Database does not exist yet.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  destination = resolve(process.argv[2] || resolve(PROJECT_ROOT, `backups/masjiomar-${stamp}.sqlite`));
  const publicDir = resolve(PROJECT_ROOT, 'public');
  if (destination === publicDir || destination.startsWith(publicDir + sep)) throw new Error('Backups must stay outside the public directory.');
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  closeSync(openSync(destination, 'wx', 0o600));
  reserved = true;
  db = openDatabase(databasePath());
  await backup(db, destination);
  chmodSync(destination, 0o600);
  console.log(`Database backup created: ${destination}`);
  console.log('Keep it private: it contains account password hashes and session records.');
} catch (error) {
  if (reserved && destination) { try { unlinkSync(destination); } catch {} }
  console.error(`Backup failed: ${error.message}`);
  process.exitCode = 1;
} finally { if (db) db.close(); }
