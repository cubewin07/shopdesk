// Throwaway recon recorder: appends what the read-only Sapo recon extension posts to captures/*.jsonl.
// Binds to 127.0.0.1 only. captures/ holds real buyer data and is git-ignored.
import { createServer } from 'node:http';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 47819;
const dir = join(dirname(fileURLToPath(import.meta.url)), 'captures');
mkdirSync(dir, { recursive: true });
const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
const out = createWriteStream(file, { flags: 'a' });
let count = 0;

createServer((req, res) => {
  if (req.headers.host !== `127.0.0.1:${PORT}` || req.method !== 'POST' || req.url !== '/record') {
    res.writeHead(404).end();
    return;
  }
  let body = '';
  req.on('data', (c) => {
    body += c;
    if (body.length > 2_000_000) req.destroy();
  });
  req.on('end', () => {
    try {
      const items = JSON.parse(body);
      for (const it of Array.isArray(items) ? items : [items]) {
        out.write(JSON.stringify({ ts: new Date().toISOString(), ...it }) + '\n');
        count++;
      }
      res.writeHead(204).end();
      process.stdout.write(`\rrecorded ${count} items → ${file}`);
    } catch {
      res.writeHead(400).end();
    }
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Sapo recon recorder on http://127.0.0.1:${PORT} → ${file}`));
