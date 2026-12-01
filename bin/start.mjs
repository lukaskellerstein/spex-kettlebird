// The entry of the store (contracts/operator.md → "The entry").
// Plain JavaScript with no syntax newer than ES2020, no imports, and no
// top-level await, so that an old Node can still read this file and print a
// plain message. A .ts file cannot do this: an old Node fails before its
// first line runs.
//
// The two texts below are copies of oldNode() and unexpected() in
// src/messages.ts. tests/process/launcher.test.ts keeps them equal.

const version = process.versions.node;
if (Number(version.split('.')[0]) < 26) {
  console.error(
    `The store cannot start, because it needs Node.js 26 or newer, and this computer has Node.js ${version}. Install Node.js 26 LTS from https://nodejs.org and start the store again.`,
  );
  process.exit(1);
}

// Work in the store folder, the parent of bin/.
process.chdir(decodeURIComponent(new URL('..', import.meta.url).pathname));

import('../src/main.ts').catch((error) => {
  const details = error?.stack ? error.stack : String(error);
  console.error(
    `The store stopped because of an error it did not expect. Start it again. If this happens again, send the text in this window to your developer.\n\nDetails for a developer:\n${details}`,
  );
  process.exit(1);
});
