import { getDb, closeDb } from './db.js';
import { seedIfEmpty, seedAll } from './seed.js';

const force = process.argv.includes('--force');
const db = getDb();
const result = force ? seedAll(db) : seedIfEmpty(db);
console.log(JSON.stringify(result, null, 2));
closeDb();
