# AtlasNexus — Spatial Web Architecture & Content Network Architect

Unified production-grade spatial web application merging **Web Architecture Mapping** (directory prefix trees, `.xml` / `.xml.gz` recursive sitemaps, Miller columns, collapsible trees, mind maps, Folder MOCs) and **Internal & External Content Link Network Analysis** (directed HTML link crawling, anchor & placement context, iterative 20-pass PageRank, BFS click-depth, sitemap orphan detection, cross-silo matrix, and IR-efficiency link recommendations).

**Live Hosted App (GitHub Pages)**: https://iliassami.github.io/atlas-nexus/

## Quick Launch

### Option A: Zero-Build Standalone / GitHub Pages
Open `index.html` directly in any modern browser, visit the GitHub Pages deployment, or serve statically:
```bash
python3 -m http.server 4173
```

### Option B: High-Speed Local Crawl Relay (Recommended for Live Site Crawls)
Runs with zero external npm dependencies using Node.js (`>=18`) to bypass browser CORS limits and capture exact HTTP status codes, redirects, `X-Robots-Tag`, and response latency:
```bash
node server.mjs
```
Then open `http://127.0.0.1:4173`.
