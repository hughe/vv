---
id: 4af39998
title: "Epic: merge mdv and htv into a single viewer called vv"
tags: [vv, epic]
status: closed
created_at: 2026-12-07T18:49:18Z
priority: 1
closed_at: 2026-12-07T18:58:28Z
slug: epic-merge-mdv-and-htv-into-a-single-vie
---

# Epic: merge mdv and htv into a single viewer called vv

## Description

# Goal

Merge `mdv` (markdown viewer, live reload) and `htv` (HTML viewer, live reload) into one
program, **`vv`**, living in a new top-level `vv/` directory in this repo.

`vv <file>` starts one local web server and opens the file in the browser. It must:

1. **View either kind of file** — `.md` files are rendered GitHub-style (mdv's pipeline:
   GFM, front matter table, highlight.js, mermaid); `.html`/`.htm` files are served raw
   with the reload script injected (htv's pipeline). Anything else under the root is
   served as a static asset.
2. **Live reload** every viewed page when its file changes (both programs already do this;
   keep the behaviour: in-place swap for HTML, reload for markdown).
3. **Navigate between MD and HTML and back** — links in a markdown file to `.html` files
   (and vice versa, and `.md` ↔ `.md`) just work, because every file is served from the
   same server root. Plus a small breadcrumb/dir-listing page so you can click your way
   around without editing links.
4. **Multiple windows/tabs** — any number of pages may be open at once (multiple files on
   the command line open multiple tabs; the user may also open more tabs by hand). Each
   page registers the file it is viewing; only viewed files are watched.
5. **Exit only when all tabs/windows are gone** — the process stays alive while at least
   one page is connected, and exits (after the 3s grace period) once every websocket
   has gone. `-n/--no-watch` one-shot mode is kept for scripts/tests.

# Key design decisions (from reading the code)

- **Take htv's server as the base**: it already has a server root (git root with fallback
  to the file's directory), safe URL→path resolution, MIME table, `/` redirect, per-page
  "hello" registration, refcounted per-file watchers and exit-when-all-disconnected.
  mdv's server is single-file and single-page, so it has less to reuse.
- **Take mdv's `render.ts` unchanged** as the markdown pipeline (`render.ts` + its
  `util.ts` escapeHtml). Hook it into the request handler: if the resolved path ends in
  `.md`/`.markdown`, `buildPageForFile()` instead of `readFile`.
- **Two client scripts, one websocket protocol** (keep both, they are small):
  - HTML pages: htv's `CLIENT_SCRIPT` (in-place swap, scroll preserved, `TITLE - 5m ✓`).
  - Markdown pages: mdv's reload script. Both send/receive the same `{type:"changed"}`.
    Later task: consider unifying into one script.
- **Root is the git repo** (htv rule), so relative links from `docs/a.md` to
  `../site/b.html` resolve. mdv only served the file's own directory; vv keeps the
  fallback-with-warning when there is no `.git`.
- **Links to `.md` files in rendered markdown** are rewritten/served so they point at the
  rendered page (no change needed: the browser asks for `/x.md`, the server renders it).
  Missing-file links return a styled 404 page with a link back.
- **Directory URLs** (`/docs/`) render a simple HTML index of `.md`/`.html` files in that
  directory (with the reload script injected) — this is the "navigate" affordance.
- **CLI**: `vv [--host <host>] [-n] <file>... [port]`; env `VV_HOST`, `VV_NO_OPEN`,
  `VV_BIN_DIR`; bin name `vv`. Multiple files → multiple tabs opened.
- **Project layout**: `vv/` with `package.json`, `tsconfig.json`, `src/{index,root,util,
  render,inject,watch}.ts`, `tests/vv.spec.ts` (Playwright), `install.sh`, `README.md`,
  `LICENSE`. mdv's deps (marked, highlight.js, ws) + htv's devDeps.
- `mdv/` and `htv/` are left untouched and are **excluded from the git repo** (per the
  prompt); they remain as reference implementations.

# Tasks (children)

Ordered; each is small and independently testable. See the child pearls.

# Outcome (2026-12-07)

`vv` is implemented in `vv/` and committed; `npm test` is green (13 Playwright tests).

## Requirements → evidence
- View either kind: `.md`/`.markdown` rendered via mdv's pipeline; `.html`/`.htm` served raw with injected script; anything else streamed. Tests: "renders markdown…", "serves HTML…".
- Live reload: single shared client script (`inject.ts`, htv's in-place swap with scroll preservation) is used for **both** kinds — markdown pages swap instead of full-reload, so mermaid/hljs scripts re-run. Test: "markdown page reloads on change; HTML swaps in place".
- Navigate MD ↔ HTML: same server root, so links work both ways; plus a floating nav bar (breadcrumb + sibling `.md`/`.html` links, `--no-chrome` to disable) and directory-listing pages (`/docs/`) that refresh when files are added. Tests: "navigates markdown -> HTML -> markdown…", "directory listing refreshes…".
- Multiple tabs/windows: `vv a.md b.html` opens a tab per file; extra tabs by hand are tracked; watchers are per-file and refcounted. Test: "several files open in tabs…".
- Exit only when all are gone: 3s grace after the last websocket closes. Test: closes one tab (server alive after 4s), closes the rest (server exits).

## Deviations from the plan
- Markdown pages use htv's swap script rather than mdv's `location.reload()` (one script, better UX).
- Directory listings watch their directory so they refresh live (added to `watch.ts`).
- `--no-chrome` flag added.
