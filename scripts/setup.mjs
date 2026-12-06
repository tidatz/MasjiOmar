import { openDatabase } from '../server/database.mjs';
import { createAdmin } from '../server/auth.mjs';
import { loadEnvironment, databasePath } from '../server/environment.mjs';
import { setupInput } from '../server/cli-input.mjs';

loadEnvironment();
let db;
try {
  db = openDatabase(databasePath());
  if (db.prepare('SELECT COUNT(*) AS count FROM admins').get().count > 0) throw new Error('Super Admin tayari yupo. Tumia npm run reset-admin ikiwa umesahau nenosiri.');
  const input = await setupInput();
  const account = await createAdmin(db, input);
  console.log(`Akaunti ya ${account.email} imeundwa. Ingia kwenye /supadmin kwa nenosiri uliloweka.`);
} catch (error) {
  console.error(`Setup failed: ${error.message}`);
  process.exitCode = 1;
} finally { if (db) db.close(); }
