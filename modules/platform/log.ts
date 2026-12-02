// Structured logging. Fields are ids, counts and amounts only: never name, address or email (INV-7).

export const logged: { event: string; fields: Record<string, string | number | boolean> }[] = [];

export function logEvent(event: string, fields: Record<string, string | number | boolean> = {}): void {
  logged.push({ event, fields });
  if (logged.length > 500) logged.shift();
  if (process.env.NODE_ENV === "test") return;
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}
