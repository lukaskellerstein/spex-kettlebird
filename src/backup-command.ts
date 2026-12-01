// `npm run backup` runs this file.

import { backupStore } from './backup.ts';
import { readConfig } from './config.ts';

try {
  const { dataDir } = readConfig(process.env);
  const folder = await backupStore(dataDir, new Date());
  console.log(`Backup saved to ${folder}`);
  console.log('Copy this folder to a USB stick or a cloud folder, too.');
} catch (err) {
  // The owners read this, so one plain line, not a stack trace.
  console.error((err as Error).message);
  process.exit(1);
}
