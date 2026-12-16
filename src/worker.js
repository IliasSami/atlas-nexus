/**
 * AtlasNexus — Cloudflare Edge Worker (Static Assets / Cached Origin + Streaming Crawl Relay)
 * Serves index.html via env.ASSETS (when deployed via Wrangler) or cached GitHub Pages origin,
 * and exposes /api/health & /api/fetch for CORS-free parallel HTML/sitemap crawling at the edge.
 */

const BLOCKED_HOST_RE = /^(localhost|127\.\d+\.\d+\.\d+|0\.\d+\.\d+\.\d+|::1|\[::1\]|169\.254\.\d+\.\d+|metadata\.google\.internal|.*\.local|.*\.internal|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[?(fc|fd)[0-9a-f:]+\]?|\[?fe80:[0-9a-f:]+\]?)$/i;
const FALLBACK_ORIGIN_URL = 'https://iliassami.github.io/atlas-nexus/index.html?v=3.1.0';
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const FETCH_DEADLINE_MS = 14000;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    }
  });
}

function guardUpstreamStream(body, timer, maxBytes) {
  if (!body) {
    clearTimeout(timer);
    return null;
  }
  let totalBytes = 0;
  let cleared = false;
  const finishTimer = () => {
    if (!cleared) {
      cleared = true;
      clearTimeout(timer);
    }
  };
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      totalBytes += chunk.byteLength || 0;
      if (totalBytes > maxBytes) {
        finishTimer();
        controller.terminate();
        return;
      }
      controller.enqueue(chunk);
    },
    flush() {
      finishTimer();
    },
    cancel() {
      finishTimer();
    }
  }));
}

export default {
  async fetch(request, env) {
    const reqUrl = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Expose-Headers': 'X-Final-Url, X-Upstream-Status, X-X-Robots-Tag, X-Content-Type, X-Latency-Ms'
        }
      });
    }

    if (reqUrl.pathname === '/api/health') {
      return jsonResponse({ ok: true, engine: 'atlasnexus-cf-worker', version: '3.1.0' });
    }

    if (reqUrl.pathname === '/favicon.ico') {
      return new Response(null, { status: 204 });
    }

    if (reqUrl.pathname === '/api/fetch') {
      const targetRaw = reqUrl.searchParams.get('url');
      if (!targetRaw) return jsonResponse({ error: 'Missing ?url= parameter' }, 400);

      let target;
      try {
        target = new URL(targetRaw);
      } catch {
        return jsonResponse({ error: 'Invalid target URL' }, 400);
      }

      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        return jsonResponse({ error: 'Only http/https protocols supported' }, 400);
      }
      if (BLOCKED_HOST_RE.test(target.hostname)) {
        return jsonResponse({ error: 'Private/internal host blocked' }, 403);
      }

      const t0 = Date.now();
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
          if (BLOCKED_HOST_RE.test(finalParsed.hostname)) {
            clearTimeout(timer);
            try { await upstream.body?.cancel(); } catch {}
            return jsonResponse({ error: 'Redirect to private/internal host blocked' }, 403);
          }
        } catch {}

        const contentLen = Number(upstream.headers.get('content-length') || 0);
        if (contentLen > MAX_BODY_BYTES) {
          clearTimeout(timer);
          try { await upstream.body?.cancel(); } catch {}
          return jsonResponse({ error: 'Upstream payload exceeds 8MB limit' }, 413);
        }

        const latency = Date.now() - t0;
        const cType = upstream.headers.get('content-type') || 'application/octet-stream';
        const xRobots = upstream.headers.get('x-robots-tag') || '';
        const guardedBody = guardUpstreamStream(upstream.body, timer, MAX_BODY_BYTES);

        return new Response(guardedBody, {
          status: 200,
          headers: {
            'Content-Type': cType,
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'X-Final-Url, X-Upstream-Status, X-X-Robots-Tag, X-Content-Type, X-Latency-Ms',
            'X-Final-Url': finalHref,
            'X-Upstream-Status': String(upstream.status),
            'X-X-Robots-Tag': xRobots,
            'X-Content-Type': cType,
            'X-Latency-Ms': String(latency),
            'Cache-Control': 'no-store'
          }
        });
      } catch (err) {
        clearTimeout(timer);
        console.error(JSON.stringify({ message: 'upstream fetch failed', target: target.href, error: err instanceof Error ? err.message : String(err) }));
        return jsonResponse({ error: err instanceof Error ? err.message : 'Upstream fetch failed' }, 502);
      }
    }

    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    if (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html') {
      const originRes = await fetch(FALLBACK_ORIGIN_URL, {
        cf: { cacheEverything: true, cacheTtl: 300 }
      });
      return new Response(originRes.body, {
        status: originRes.ok ? 200 : 502,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    return new Response('Not found', { status: 404 });
  }
};
