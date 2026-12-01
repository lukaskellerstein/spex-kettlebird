// Fills an empty data file with sample products: `npm run seed`.
import { dataFile } from './config.ts';
import { openDb } from './db.ts';
import { seedProducts, SeedRefusedError } from './seed-data.ts';
import { t } from './texts.ts';

const file = dataFile();
const db = openDb(file);
try {
  const added = seedProducts(db, file);
  console.log(t.seedDone(added, file));
} catch (err) {
  if (!(err instanceof SeedRefusedError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  db.close();
}
