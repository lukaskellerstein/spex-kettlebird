// JSON-lines logging to stdout: {time, level, msg, ...fields}, `msg` a dotted event name.
// Never log setting values, personal data, secrets, cookies or request bodies.

import type { Clock } from './clock.ts';

export type LogLevel = 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

export type Log = {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
};

export type CreateLogOptions = {
  clock: Clock;
  // Receives one JSON line, without the trailing newline.
  write?: (line: string) => void;
};

const reservedKeys = new Set(['time', 'level', 'msg']);

// Log fields that say what went wrong without repeating a setting value: the
// error's `code`, plus node:sqlite's `errcode` and `errstr` when present.
// Never the message, which can carry a file path.
export function errorCodeFields(error: unknown): LogFields {
  const { code, errcode, errstr } = (typeof error === 'object' && error !== null ? error : {}) as {
    code?: unknown;
    errcode?: unknown;
    errstr?: unknown;
  };
  const fields: LogFields = { code: typeof code === 'string' ? code : null };
  if (typeof errcode === 'number') fields.errcode = errcode;
  if (typeof errstr === 'string') fields.errstr = errstr;
  return fields;
}

function writeToStdout(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function createLog({ clock, write = writeToStdout }: CreateLogOptions): Log {
  function emit(level: LogLevel, msg: string, fields: LogFields = {}): void {
    const entry: Record<string, unknown> = { time: clock.now().toISOString(), level, msg };
    for (const [key, value] of Object.entries(fields)) {
      if (!reservedKeys.has(key)) entry[key] = value;
    }
    write(JSON.stringify(entry));
  }
  return {
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
  };
}
