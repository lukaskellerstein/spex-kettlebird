export type Logger = {
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
};

function line(level: string, msg: string, extra?: Record<string, unknown>): string {
  const time = new Date().toISOString();
  return extra ? `${time} ${level} ${msg} ${JSON.stringify(extra)}` : `${time} ${level} ${msg}`;
}

export const consoleLogger: Logger = {
  info: (msg, extra) => console.log(line("INFO ", msg, extra)),
  warn: (msg, extra) => console.warn(line("WARN ", msg, extra)),
  error: (msg, extra) => console.error(line("ERROR", msg, extra)),
};

export const silentLogger: Logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

export function errorInfo(err: unknown): Record<string, unknown> {
  if (err instanceof Error) return { error: err.message, stack: err.stack };
  return { error: String(err) };
}
