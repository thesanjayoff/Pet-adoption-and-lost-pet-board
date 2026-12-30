import { getDb, closeDb } from './db.js';
import { seedIfEmpty } from './seed.js';
import { evaluateMatching, evaluateAntiScam, getPilotSummary } from './modules/evaluation.js';

const db = getDb();
seedIfEmpty(db);
const report = {
  generatedAt: new Date().toISOString(),
  matching: evaluateMatching({ pairCount: 110, threshold: 0.55 }),
  antiScam: evaluateAntiScam(),
  pilot: getPilotSummary(db),
};
console.log(JSON.stringify(report, null, 2));
closeDb();
