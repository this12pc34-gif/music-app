import { initDatabase } from '../src/db/database.js';
import { runDatabaseBackup } from '../src/lib/backup.js';

const db = await initDatabase();
const result = await runDatabaseBackup(db);
process.stdout.write(`Backup created: ${JSON.stringify(result)}\n`);
