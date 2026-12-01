import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A path to a data file that does not exist yet, in a new temp folder. */
export function freshDataFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'kettlebird-')), 'data', 'kettlebird.sqlite');
}
