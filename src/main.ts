import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const app = createApp(config);
await app.listen();

console.log(`Kettlebird runs at ${config.baseUrl}`);
console.log(`  Store:        ${config.baseUrl}/`);
console.log(`  Back office:  ${config.baseUrl}/admin`);
console.log(`  Data file:    ${config.dbFile}`);
if (config.smtp) {
  const { host, port, security } = config.smtp;
  console.log(`  Email:        SMTP ${host}:${port} (${security}), failed emails go to ${config.outboxDir}`);
} else {
  console.log(`  Email outbox: ${config.outboxDir} (no SMTP_HOST, so nothing is really sent)`);
}
console.log('  Payments:     fake provider, test mode — no real money');
if (app.setup.code) {
  console.log('');
  console.log('  No owner accounts yet. Open the back office and use this one-time setup code:');
  console.log(`      ${app.setup.code}`);
}

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log('Stopping…');
    app.close().then(() => process.exit(0));
  });
}
