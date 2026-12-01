import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { createTestClock } from '../../test/harness.ts';
import type { LogFields } from '../lib/log.ts';
import { createLog } from '../lib/log.ts';
import { warnReadableByOthers } from './index.ts';

const root = mkdtempSync(path.join(tmpdir(), 'kettlebird-modes-'));
after(() => rmSync(root, { recursive: true, force: true }));

function capture(): { lines: LogFields[]; log: ReturnType<typeof createLog> } {
  const lines: LogFields[] = [];
  return { lines, log: createLog({ clock: createTestClock(), write: (line) => lines.push(JSON.parse(line) as LogFields) }) };
}

function file(name: string, mode: number): string {
  const target = path.join(root, name);
  writeFileSync(target, 'x');
  chmodSync(target, mode);
  return target;
}

function folder(name: string, mode: number): string {
  const target = path.join(root, name);
  mkdirSync(target);
  chmodSync(target, mode);
  return target;
}

describe('file modes', () => {
  test('story 1.3 AC 7: a file or folder readable by group or others gets one warning naming what it is and its mode, never the path', () => {
    const { lines, log } = capture();
    const warned = warnReadableByOthers(log, [
      { what: 'DATA_FILE', path: file('secret-data.sqlite', 0o644) },
      { what: 'BACKUP_DIR', path: folder('secret-backups', 0o750) },
      { what: 'settings file', path: file('secret.env', 0o604) },
    ]);
    assert.deepEqual(warned, ['DATA_FILE', 'BACKUP_DIR', 'settings file']);
    assert.deepEqual(
      lines.map((line) => [line.level, line.msg, line.what, line.mode]),
      [
        ['warn', 'file.readable_by_others', 'DATA_FILE', '0644'],
        ['warn', 'file.readable_by_others', 'BACKUP_DIR', '0750'],
        ['warn', 'file.readable_by_others', 'settings file', '0604'],
      ],
    );
    assert.doesNotMatch(JSON.stringify(lines), /secret|kettlebird-modes/);
  });

  test('story 1.3 AC 7: owner-only modes and missing paths give no warning', () => {
    const { lines, log } = capture();
    const warned = warnReadableByOthers(log, [
      { what: 'DATA_FILE', path: file('private.sqlite', 0o600) },
      { what: 'BACKUP_DIR', path: folder('private-backups', 0o700) },
      { what: 'settings file', path: file('writable-by-group.env', 0o620) },
      { what: 'BACKUP_DIR', path: path.join(root, 'not-made-yet') },
    ]);
    assert.deepEqual(warned, []);
    assert.deepEqual(lines, []);
  });
});
