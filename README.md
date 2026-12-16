# AtlasNexus — Spatial Web Architecture & Content Network Architect

Unified production-grade spatial web application merging **Web Architecture Mapping** (directory prefix trees, `.xml` / `.xml.gz` recursive sitemaps, Miller columns, collapsible trees, mind maps, Folder MOCs) and **Internal & External Content Link Network Analysis** (directed HTML link crawling, anchor & placement context, iterative 20-pass PageRank, BFS click-depth, sitemap orphan detection, cross-silo matrix, and IR-efficiency link recommendations).

**Live Previews**
- **Cloudflare Workers (Full App + Edge Crawl Relay)**: https://atlas-nexus.iliassami57.workers.dev/
- **GitHub Pages (Static Mirror / Browser Multi-Relay)**: https://iliassami.github.io/atlas-nexus/

## Quick Launch

### Option A: Cloudflare Workers (Edge Relay + Static Assets)
Deployed via [`wrangler.jsonc`](./wrangler.jsonc) and [`src/worker.js`](./src/worker.js), providing `/api/health` and SSRF-protected streaming `/api/fetch` at the Cloudflare edge so live crawls bypass browser CORS restrictions while capturing upstream HTTP status codes, final redirect URLs, `X-Robots-Tag`, and latency:
```bash
npx wrangler deploy
```

### Option B: High-Speed Local Node.js Crawl Relay
Runs with zero external npm dependencies using Node.js (`>=18`) to bypass browser CORS limits locally:
```bash
node server.mjs
```
Then open `http://127.0.0.1:4173`.

### Option C: Zero-Build Standalone / GitHub Pages
Open [`index.html`](./index.html) directly in any modern browser, use the GitHub Pages mirror, or serve statically:
```bash
python3 -m http.server 4173
```
