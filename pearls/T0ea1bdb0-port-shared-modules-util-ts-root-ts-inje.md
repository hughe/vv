---
id: 0ea1bdb0
title: "Port shared modules: util.ts, root.ts, inject.ts from htv"
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:29Z
parent: 4af39998
closed_at: 2026-12-07T18:52:03Z
slug: port-shared-modules-util-ts-root-ts-inje
---

# Port shared modules: util.ts, root.ts, inject.ts from htv

## Description

Copy `htv/src/util.ts` (escapeHtml, resolveUrlPath, MIME_TYPES), `root.ts` (findServerRoot), `inject.ts` (CLIENT_SCRIPT + injectScript) into `vv/src/`. Rename `data-htv`/`__htvActive` markers to `data-vv`/`__vvActive`. Add `.md`/`.markdown` → `text/markdown` to MIME (only used for raw fetches). Unit-check: `injectScript` inserts before `</body>` and at end for malformed docs.
