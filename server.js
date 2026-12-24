#!/usr/bin/env node
/**
 * Zero-dependency HTTP server: the JSON API plus the static app.
 *
 *   node server.js            -> http://localhost:3000
 *   PORT=8080 node server.js
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNetwork } from './src/core/router.js';
import { createApiHandler, sendError } from './src/api/handler.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const metro = JSON.parse(await readFile(join(ROOT, 'data/metro.json'), 'utf8'));
const network = createNetwork(metro);
const handleApi = createApiHandler(network);

async function serveStatic(req, res, pathname) {
  let relative = decodeURIComponent(pathname);
  if (relative === '/' || relative === '') relative = '/index.html';
  const absolute = normalize(join(ROOT, relative));
  if (!absolute.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
    sendError(res, 403, 'forbidden', 'Path escapes the project root.');
    return;
  }
  try {
    const info = await stat(absolute);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(absolute);
    const type = MIME[extname(absolute).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'content-type': type,
      'content-length': body.length,
      'cache-control': extname(absolute) === '.html' ? 'no-cache' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    sendError(res, 404, 'not-found', `Nothing at ${pathname}`);
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      handleApi(req, res, url);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(res, 405, 'method-not-allowed', `${req.method} is not supported.`);
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendError(res, 500, 'internal-error', 'Unexpected server error.');
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const s = network.graph.stats;
  console.log(`Cairo Metro Router -> http://${HOST}:${PORT}`);
  console.log(`  ${s.stations} stations, ${s.lines} lines, ${s.stationLinePairs} platforms, ${s.edges} directed edges, ${s.interchanges} interchanges`);
});
