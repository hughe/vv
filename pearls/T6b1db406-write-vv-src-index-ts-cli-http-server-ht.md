---
id: 6b1db406
title: Write vv/src/index.ts CLI + HTTP server (htv server generalised)
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:30Z
parent: 4af39998
closed_at: 2026-12-07T18:52:54Z
slug: write-vv-src-index-ts-cli-http-server-ht
---

# Write vv/src/index.ts CLI + HTTP server (htv server generalised)

## Description

Based on htv/src/index.ts. Changes:
- USAGE/branding: `vv - view markdown and HTML files with live reload`. Accept one or more `<file>` args (any of .md, .html, .htm; last numeric arg = port). Env VV_HOST / VV_NO_OPEN.
- Request handler: resolve path under root; if `.md`/`.markdown` → `buildPageForFile()`; if `.html/.htm` → injectScript; else stream with MIME. Directory path (ends with `/`) → directory listing (next task). 404 page styled with a link back to `/`.
- `/` redirects to the FIRST file given. Each file given is opened in a new tab (call openUrl once per file). Log `serving <rel> at <url> (root: …)`.
- Keep one-shot `-n` idle shutdown and SIGINT handling.
- `--version` prints `vv x.y.z`; `--help` prints usage. Test: `node dist/index.js test.md`, `node dist/index.html`.
