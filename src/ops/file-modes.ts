// Boot warns when the data file, the backup folder or the settings file can be
// read by group or others (AD-20). It names what, never the path.

import { statSync } from 'node:fs';
import type { Log } from '../lib/log.ts';
import { errorCodeFields } from '../lib/log.ts';

export type FileModeTarget = {
  what: 'DATA_FILE' | 'BACKUP_DIR' | 'settings file';
  path: string;
};

// Logs one `file.readable_by_others` warning for each target whose mode has a
// group or other read bit; a target that does not exist is skipped. Returns
// the targets it warned about.
export function warnReadableByOthers(log: Log, targets: readonly FileModeTarget[]): FileModeTarget['what'][] {
  const warned: FileModeTarget['what'][] = [];
  for (const { what, path } of targets) {
    let mode: number;
    try {
      mode = statSync(path).mode & 0o777;
    } catch (error) {
      if ((error as { code?: unknown }).code !== 'ENOENT') log.warn('file.mode_unchecked', { what, ...errorCodeFields(error) });
      continue;
    }
    if ((mode & 0o044) !== 0) {
      log.warn('file.readable_by_others', { what, mode: `0${mode.toString(8).padStart(3, '0')}` });
      warned.push(what);
    }
  }
  return warned;
}
