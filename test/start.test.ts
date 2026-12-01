import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dataFile, repoRoot } from '../src/config.ts';
import { freshDataFile } from './helpers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

test('npm start runs src/main.ts with node, with no build step', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.start, 'node src/main.ts');
});

test('the start command serves / with status 200', async () => {
  const file = freshDataFile();
  // A clean environment: no real keys reach the app.
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: root,
    env: { PATH: process.env.PATH ?? '', KETTLEBIRD_DATA: file, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
        const found = out.match(/http:\/\/\S+/);
        if (found) resolve(found[0]);
      });
      child.stderr.on('data', (chunk) => process.stderr.write(chunk));
      child.on('exit', (code) => reject(new Error(`app stopped with code ${code}`)));
    });
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html; charset=utf-8/);
  } finally {
    child.kill();
  }
});

test('the data file path is one setting, with a default under data/', () => {
  assert.equal(dataFile({ KETTLEBIRD_DATA: '/srv/kettlebird/store.sqlite' }), '/srv/kettlebird/store.sqlite');
  assert.equal(dataFile({}), `${repoRoot}/data/kettlebird.sqlite`);
});

test('the data folder is in .gitignore', () => {
  const ignore = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8');
  assert.match(ignore, /^\/?data\/$/m);
});
