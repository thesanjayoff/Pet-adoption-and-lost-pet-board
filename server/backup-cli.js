import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backup } from 'node:sqlite';
import { BACKUPS_DIR, DB_PATH } from './config.js';
import { getDb, closeDb } from './db.js';

export async function createBackup(label = '') {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = label ? `-${label.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  const target = path.join(BACKUPS_DIR, `uyir-nanbar-${stamp}${safeLabel}.db`);
  const db = getDb();
  await backup(db, target);
  return target;
}

export function restoreBackup(backupFile, targetPath = DB_PATH) {
  if (!fs.existsSync(backupFile)) {
    throw new Error(`Backup file not found: ${backupFile}`);
  }
  closeDb();
  const tmpTarget = `${targetPath}.restore-tmp`;
  fs.copyFileSync(backupFile, tmpTarget);
  fs.renameSync(tmpTarget, targetPath);
  return targetPath;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const cmd = process.argv[2] || 'backup';
  if (cmd === 'backup') {
    const file = await createBackup(process.argv[3] || 'manual');
    console.log('Backup created:', file);
  } else if (cmd === 'restore') {
    const src = process.argv[3];
    if (!src) {
      console.error('Usage: node server/backup-cli.js restore <path-to-backup.db>');
      process.exit(1);
    }
    const dest = restoreBackup(path.resolve(src));
    console.log('Restored to:', dest);
  }
}
