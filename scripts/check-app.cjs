// Checks a packaged ShopDesk.app without opening it: loads better-sqlite3 the way the packaged
// main.cjs does and opens a database in memory. Run it on a copy outside the repo, because inside
// it the app would quietly use the repo's own node_modules.
//   ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/check-app.cjs /path/to/ShopDesk.app
const { createRequire } = require('node:module');
const path = require('node:path');

const app = path.resolve(process.argv[2] ?? '');
const load = createRequire(path.join(app, 'Contents/Resources/app.asar/.vite/build/main.cjs'));
try {
  const file = load.resolve('better-sqlite3');
  if (!file.startsWith(app + path.sep)) throw new Error(`better-sqlite3 was found outside the app: ${file}`);
  const Database = load('better-sqlite3');
  const db = new Database(':memory:');
  console.log(`ok sqlite ${db.prepare('SELECT sqlite_version() AS v').get().v}`);
  db.close();
} catch (e) {
  console.error(`not usable: ${String(e.message).split('\n')[0]}`);
  process.exit(1);
}
