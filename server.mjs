#!/usr/bin/env node
/**
 * AtlasNexus — Zero-Dependency Production Static Server & High-Speed Crawl Relay
 * Features:
 *   - Serves index.html and static assets on localhost
 *   - Exposes /api/health and /api/fetch for CORS-free parallel HTML/sitemap crawling
 *   - Reports final redirect URL, HTTP status, X-Robots-Tag, content-type, and latency
 *   - Automatically handles gzip / deflate / brotli decompression
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_FETCH === '1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const BLOCKED_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal']);
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const FETCH_DEADLINE_MS = 14000;

function isPrivateIpOrLocal(hostname) {
  const h = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(h)) return true;
  if (ALLOW_PRIVATE) return false;
  if (h === 'localhost' || /^127\./.test(h) || /^0\./.test(h) || h === '::1' || h === '[::1]') return true;
  if (/\.local$|\.internal$/i.test(h)) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^\[?(fc|fd|fe80:)/i.test(h)) return true;
  return false;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

  // CORS headers for flexibility
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'X-Final-Url, X-Upstream-Status, X-X-Robots-Tag, X-Content-Type, X-Latency-Ms');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (reqUrl.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, engine: 'atlasnexus-node-relay', version: '3.1.0' }));
    return;
  }

  if (reqUrl.pathname === '/api/fetch') {
    const targetRaw = reqUrl.searchParams.get('url');
    if (!targetRaw) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing ?url= parameter' }));
      return;
    }

    let target;
    try {
      target = new URL(targetRaw);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid target URL' }));
      return;
    }

    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Only http/https protocols supported' }));
      return;
    }

    if (isPrivateIpOrLocal(target.hostname)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Private host access blocked (set ALLOW_PRIVATE_FETCH=1 for local staging tests)' }));
      return;
    }

    const t0 = performance.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_DEADLINE_MS);

    try {
      const upstream = await fetch(target.href, {
        method: 'GET',
        redirect: 'follow',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'AtlasNexusBot/3.1 (+https://iliassami.com; spatial-architecture-crawler)',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      });

      const finalHref = upstream.url || target.href;
      try {
        const finalParsed = new URL(finalHref);
        if (isPrivateIpOrLocal(finalParsed.hostname)) {
          clearTimeout(timer);
          try { await upstream.body?.cancel(); } catch {}
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Redirect target host blocked' }));
          return;
        }
      } catch {}

      const contentLen = Number(upstream.headers.get('content-length') || 0);
      if (contentLen > MAX_BODY_BYTES) {
        clearTimeout(timer);
        try { await upstream.body?.cancel(); } catch {}
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Upstream body exceeds 8MB limit' }));
        return;
      }

      // Keep abort timer active across body download so slow chunked bodies cannot stall slots
      const ab = await upstream.arrayBuffer();
      clearTimeout(timer);
      if (ab.byteLength > MAX_BODY_BYTES) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Upstream body exceeds 8MB limit' }));
        return;
      }

      const buf = Buffer.from(ab);
      const latency = Math.round(performance.now() - t0);
      const xRobots = upstream.headers.get('x-robots-tag') || '';
      const cType = upstream.headers.get('content-type') || 'application/octet-stream';

      res.writeHead(200, {
        'Content-Type': cType,
        'X-Final-Url': finalHref,
        'X-Upstream-Status': String(upstream.status),
        'X-X-Robots-Tag': xRobots,
        'X-Content-Type': cType,
        'X-Latency-Ms': String(latency),
        'Cache-Control': 'no-store'
      });
      res.end(buf);
    } catch (err) {
      clearTimeout(timer);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err?.message || 'Upstream fetch failed' }));
    }
    return;
  }

  if (reqUrl.pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Static file serving
  const safePath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
  const resolved = path.normalize(path.join(__dirname, safePath));
  if (!resolved.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`AtlasNexus Spatial Architect running at http://${HOST}:${PORT}`);
});
