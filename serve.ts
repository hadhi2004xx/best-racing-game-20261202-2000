// Minimal static server for local play-testing: serves game/ on :8080.
// Node 22 stdlib only. Run from the repository root: `node serve.ts`,
// then open http://localhost:8080 in a desktop browser.

import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, 'game');
const port = Number(process.env.PORT ?? 8080);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
};

const server = createServer((req, res) => {
  const raw = decodeURIComponent(req.url?.split('?')[0] ?? '/');
  const rel = raw === '/' ? 'index.html' : raw.replace(/^\//, '');
  const path = normalize(join(root, rel));
  if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found\n');
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[extname(path)] ?? 'application/octet-stream',
    // Dev server: never serve a stale game while iterating on screenshots.
    'cache-control': 'no-cache',
  });
  res.end(readFileSync(path));
});

server.listen(port, () => {
  console.log(`Ember Ridge GP at http://localhost:${port}/ (serving game/)`);
});
