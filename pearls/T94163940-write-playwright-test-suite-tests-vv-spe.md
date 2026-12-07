---
id: "94163940"
title: Write Playwright test suite tests/vv.spec.ts and test fixtures
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:32Z
parent: 4af39998
closed_at: 2026-12-07T18:58:18Z
slug: write-playwright-test-suite-tests-vv-spe
---

# Write Playwright test suite tests/vv.spec.ts and test fixtures

## Description

Port htv/tests/htv.spec.ts helpers (startServer, makeRepo, httpGetRaw). Tests: markdown rendering (GFM/front matter/mermaid, from mdv spec); HTML injection + title status; dir listing; MD↔HTML navigation; live reload for both kinds (scroll preserved for HTML); multi-tab exit behaviour; traversal blocking; no-.git fallback warning; one-shot mode; --host/VV_HOST; --version/--help. Add `playwright.config.ts` and fixtures under `tests/fixtures/`.
