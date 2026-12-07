---
id: 0ba5aede
title: Port mdv render.ts as the markdown pipeline
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:29Z
parent: 4af39998
closed_at: 2026-12-07T18:52:54Z
slug: port-mdv-render-ts-as-the-markdown-pipel
---

# Port mdv render.ts as the markdown pipeline

## Description

Copy `mdv/src/render.ts` and `mdv/src/util.ts` (escapeHtml — merge into vv util) into `vv/src/render.ts`. Keep front matter table, GFM, hljs, mermaid. Change the watch script to mdv-style reload BUT also send `{type:"hello", path: location.pathname}` on open so the server knows which file the page views (htv protocol) — required for per-file watching. Verify `npm run build` and a manual `renderPage("# hi")` test.
