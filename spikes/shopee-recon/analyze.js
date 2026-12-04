// Summarise a recon capture: endpoints by count, WebSocket URLs/frames, and keyword hits.
// Usage: node analyze.js captures/<file>.jsonl [keyword]
const fs = require('node:fs');
const [file, keyword] = process.argv.slice(2);
if (!file) { console.error('usage: node analyze.js <capture.jsonl> [keyword]'); process.exit(1); }

const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const endpoints = new Map();
const ws = new Map();
for (const e of lines) {
  if (e.type === 'http' || e.type === 'XHR' || e.type === 'Fetch') {
    const u = new URL(e.url);
    const key = `${e.method} ${u.host}${u.pathname}`;
    const cur = endpoints.get(key) || { n: 0, status: new Set(), signedHeaders: new Set() };
    cur.n++; cur.status.add(e.status);
    for (const h of Object.keys(e.reqHeaders || {})) if (/^(x-|af-)/.test(h)) cur.signedHeaders.add(h);
    endpoints.set(key, cur);
  } else if (e.type.startsWith('ws_')) {
    const cur = ws.get(e.url) || { open: 0, recv: 0, send: 0, close: 0 };
    cur[e.type.slice(3)]++;
    ws.set(e.url, cur);
  }
}

console.log(`# ${lines.length} events\n\n## HTTP endpoints`);
for (const [k, v] of [...endpoints].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`${String(v.n).padStart(4)}  ${k}  [${[...v.status].join(',')}]${v.signedHeaders.size ? '  hdr:' + [...v.signedHeaders].join(',') : ''}`);
}
console.log('\n## WebSockets');
for (const [k, v] of ws) console.log(`${k}  ${JSON.stringify(v)}`);

if (keyword) {
  console.log(`\n## Events containing "${keyword}"`);
  for (const e of lines) {
    const s = JSON.stringify(e);
    if (s.includes(keyword)) console.log(`${e.ts} ${e.type} ${e.url || ''}\n   ${s.slice(0, 600)}\n`);
  }
}
