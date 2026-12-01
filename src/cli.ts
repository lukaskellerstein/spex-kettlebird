// Commands for the server:
//   npm run user add <email>      add a person, or change their password
//   npm run user remove <email>   remove a person
//   npm run user list             list the people who can log in
//   npm run backup [file]         write a copy of all data
//   npm run seed                  add demo products to an empty store

import path from 'node:path';
import { listUsers, MIN_PASSWORD, removeUser, setUser } from './auth.ts';
import { backupTo } from './backup.ts';
import { categories, createProduct, TEA_SIZES } from './catalog.ts';
import { ConfigError, loadConfig } from './config.ts';
import { Db } from './db.ts';

function readLine(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      data += chunk;
      const i = data.indexOf('\n');
      if (i >= 0) {
        process.stdin.off('data', onData);
        process.stdin.pause();
        resolve(data.slice(0, i).replace(/\r$/, ''));
      }
    };
    process.stdin.on('data', onData);
    process.stdin.once('end', () => resolve(data.trim()));
    process.stdin.resume();
  });
}

/** Asks for a password without showing it. Reads one line if stdin is not a terminal. */
function askHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) return readLine();
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let value = '';
    const done = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', onData);
      process.stdout.write('\n');
    };
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          done();
          resolve(value);
          return;
        }
        if (c === '\u0003') {
          done();
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', onData);
    process.stdin.resume();
  });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function user(db: Db, args: string[]): Promise<number> {
  const [action, emailArg] = args;
  const email = (emailArg ?? '').toLowerCase();
  if (action === 'list') {
    const users = listUsers(db);
    if (!users.length) console.log('Nobody can log in yet. Add a person: npm run user add you@example.com');
    for (const u of users) console.log(u.email);
    return 0;
  }
  if ((action === 'add' || action === 'remove') && !EMAIL_RE.test(email)) {
    console.error(`Write a valid email address: npm run user ${action} you@example.com`);
    return 1;
  }
  if (action === 'add') {
    const password = await askHidden(`New password for ${email} (at least ${MIN_PASSWORD} characters): `);
    if (process.stdin.isTTY) {
      const again = await askHidden('The same password again: ');
      if (again !== password) {
        console.error('The two passwords are not the same. Nothing changed.');
        return 1;
      }
    }
    try {
      const result = await setUser(db, email, password);
      console.log(result === 'added' ? `${email} can now log in at /admin.` : `Password changed for ${email}. Old logins of this person ended.`);
      return 0;
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      return 1;
    }
  }
  if (action === 'remove') {
    const ok = removeUser(db, email);
    console.log(ok ? `${email} can no longer log in.` : `There is no user ${email}.`);
    return ok ? 0 : 1;
  }
  console.error('Use: npm run user add|remove|list [email]');
  return 1;
}

const DEMO: { category: string; name: string; text: string; price: number; stock: number }[] = [
  { category: 'green', name: 'Sencha Asamushi', text: 'A bright, grassy Japanese green tea, lightly steamed.\n\nBrew 2 g for each 100 ml at 70 °C for 1 minute.', price: 650, stock: 40 },
  { category: 'green', name: 'Dragon Well', text: 'Flat, pan-fired leaves from Hangzhou. Sweet, with a note of roasted chestnut.\n\nBrew at 80 °C for 2 minutes.', price: 790, stock: 25 },
  { category: 'green', name: 'Genmaicha', text: 'Green tea with toasted rice. Warm and nutty, good after a meal.', price: 450, stock: 4 },
  { category: 'black', name: 'Assam Breakfast', text: 'Strong and malty. Takes milk well.\n\nBrew at 95 °C for 4 minutes.', price: 490, stock: 60 },
  { category: 'black', name: 'Darjeeling First Flush', text: 'Light and flowery, from the first harvest of the spring.', price: 990, stock: 15 },
  { category: 'oolong', name: 'Tie Guan Yin', text: 'A rolled oolong from Anxi. Orchid and cream. Brew it four or five times.', price: 890, stock: 20 },
  { category: 'oolong', name: 'Da Hong Pao', text: 'A roasted rock oolong. Dark, mineral, with a long finish.', price: 1290, stock: 8 },
  { category: 'herbal', name: 'Peppermint', text: 'Whole peppermint leaves. Fresh and cool, without caffeine.', price: 390, stock: 50 },
  { category: 'herbal', name: 'Rooibos Vanilla', text: 'South African rooibos with vanilla. Sweet and round, without caffeine.', price: 420, stock: 0 },
  { category: 'teapots', name: 'Cast iron teapot, 0.8 l', text: 'Keeps the tea warm for a long time. With a steel strainer.', price: 4900, stock: 5 },
  { category: 'teapots', name: 'Glass teapot, 1 l', text: 'Watch the leaves open. Heat-resistant glass, with a glass strainer.', price: 2900, stock: 10 },
  { category: 'cups', name: 'Stoneware cup, white', text: 'A small handmade cup, 120 ml.', price: 1200, stock: 24 },
];

function seed(db: Db): number {
  const count = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM products')!.n;
  if (count > 0) {
    console.log(`The store already has ${count} products. Seed adds demo products only to an empty store.`);
    return 1;
  }
  const cats = categories(db);
  for (const d of DEMO) {
    const cat = cats.find((c) => c.slug === d.category);
    if (!cat) continue;
    const factors: Record<number, number> = { 0: 1, 50: 1, 100: 1.8, 250: 4 };
    const sizes = cat.has_sizes ? [...TEA_SIZES] : [0];
    createProduct(db, {
      name: d.name,
      categoryId: cat.id,
      description: d.text,
      hidden: false,
      variants: sizes.map((size) => ({
        sizeGrams: size,
        price: Math.round((d.price * factors[size]!) / 10) * 10,
        stock: size === 250 ? Math.floor(d.stock / 4) : d.stock,
        stockBefore: null,
        active: true,
      })),
    });
  }
  console.log(`Added ${DEMO.length} demo products.`);
  return 0;
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  let config;
  try {
    // The CLI does not need production checks like SMTP; it only touches the data file.
    config = loadConfig({ ...process.env, NODE_ENV: 'development', PAYMENTS: 'fake' });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      return 1;
    }
    throw err;
  }
  const db = new Db(config.dbPath);
  try {
    switch (command) {
      case 'user':
        return await user(db, args);
      case 'backup': {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
        const file = path.resolve(args[0] ?? path.join(config.backupDir, `kettlebird-manual-${stamp}.sqlite`));
        backupTo(db, file);
        console.log(`Backup written: ${file}`);
        return 0;
      }
      case 'seed':
        return seed(db);
      default:
        console.error('Commands: user, backup, seed');
        return 1;
    }
  } finally {
    db.close();
  }
}

process.exitCode = await main();
