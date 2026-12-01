// The Kettlebird launcher: `npm start`, `npm run backup` and `npm run reset`
// all come here. It uses only plain, old JavaScript on purpose: an old Node
// cannot read the TypeScript code or node:sqlite, so the Node version check
// must run before any of it is loaded.

import { pathToFileURL } from 'url';

export var NEEDED_MAJOR = 26;

var COMMANDS = {
  start: '../src/server.ts',
  backup: '../src/commands/backup.ts',
  reset: '../src/commands/reset.ts'
};

/** Returns the error text when the Node version is too old, or null when it is fine. */
export function checkNodeVersion(version) {
  var major = parseInt(String(version).split('.')[0], 10);
  if (major >= NEEDED_MAJOR) return null;
  return 'Kettlebird needs Node.js ' + NEEDED_MAJOR + ' or newer. This computer has Node.js ' + version + '.\n' +
    'Get Node.js ' + NEEDED_MAJOR + ' from https://nodejs.org and start the store again.';
}

function fail(err) {
  // An error meant for the owners prints as its message alone; anything else
  // prints in full, so a developer can find the cause.
  if (err && err.userFacing === true) console.error(err.message);
  else console.error(err);
  process.exit(1);
}

function run(argv) {
  var problem = checkNodeVersion(process.versions.node);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  var command = argv[2] || 'start';
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, command)) {
    console.error('Unknown command "' + command + '". Use one of: npm start, npm run backup, npm run reset.');
    process.exit(1);
  }
  import(new URL(COMMANDS[command], import.meta.url).href)
    .then(function (mod) { return mod.main(); })
    .catch(fail);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv);
}
