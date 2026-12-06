import { existsSync } from 'node:fs';
import { openDatabase, transaction, writeAudit } from '../server/database.mjs';
import { hashPassword } from '../server/auth.mjs';
import { email as validateEmail } from '../server/validation.mjs';
import { loadEnvironment, databasePath } from '../server/environment.mjs';
import { setupInput } from '../server/cli-input.mjs';

loadEnvironment();
let db;
try {
  if (!existsSync(databasePath())) throw new Error('Database haipo. Anza kwa npm run setup.');
  db = openDatabase(databasePath());
  const input = await setupInput(true);
  const email = validateEmail(input.email);
  const admin = db.prepare('SELECT * FROM admins WHERE email=?').get(email);
  if (!admin) throw new Error('Akaunti ya barua pepe hiyo haijapatikana.');
  const hash = await hashPassword(input.password);
  transaction(db, () => {
    db.prepare('UPDATE admins SET password_hash=?,updated_at=? WHERE id=?').run(hash, new Date().toISOString(), admin.id);
    db.prepare('DELETE FROM sessions WHERE admin_id=?').run(admin.id);
    writeAudit(db, 'admin.password_reset', 'Nenosiri limewekwa upya kupitia terminal ya mmiliki.', admin.email);
  });
  console.log('Nenosiri limewekwa upya. Sessions zote za akaunti zimefungwa.');
} catch (error) {
  console.error(`Password reset failed: ${error.message}`);
  process.exitCode = 1;
} finally { if (db) db.close(); }
