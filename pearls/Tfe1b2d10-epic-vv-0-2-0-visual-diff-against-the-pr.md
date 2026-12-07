---
id: fe1b2d10
title: "Epic: vv 0.2.0 - visual diff against the previous git version"
tags: [vv, epic]
status: closed
created_at: 2026-12-07T20:55:11Z
priority: 1
closed_at: 2026-12-07T21:03:45Z
slug: epic-vv-0-2-0-visual-diff-against-the-pr
---

# Epic: vv 0.2.0 - visual diff against the previous git version

## Description

# Goal (from the operator)

If the viewed file is checked into git and a previous version exists, the navigation bar
gets a **diff icon** (https://www.svgrepo.com/show/332680/diff.svg). Toggling it renders a
diff of the latest version (B) against the previous committed version (A) using
https://github.com/Teamwork/visual-dom-diff (`visual-dom-diff` on npm):

- A committed, B uncommitted (working copy differs from HEAD): diff(B, A=HEAD).
- B and A both committed (working copy == HEAD): diff(B=HEAD, A=commit before it).
- If B changes while a diff is displayed, show a **reload icon**
  (https://www.svgrepo.com/svg/491064/reload) in the bar; clicking re-diffs.
- Two buttons always visible, greyed out when not applicable. Version **0.2.0**.

# Design
- `src/git.ts`: find the last two commits touching the file (`git log -n 2 --format=%H -- rel`),
  read their blobs (`git show <rev>:<rel>`); decide A/B per the rules; return
  `{ available, oldRev, oldLabel, newLabel }`. Not tracked / no second version → unavailable.
- `GET /__vv/versions?path=` → JSON with both versions rendered as HTML (markdown through the
  same pipeline, HTML raw, no injected script/bar) plus labels. `GET /__vv/visual-dom-diff.js`
  serves an esbuild browser bundle of the library (built in `npm run build`, output `dist/`).
- Bar: breadcrumb, Δ age/status, then two `<button>`s with inline SVG icons (from `assets/`),
  `disabled` unless applicable. Server sends `diffAvailable` in `ready`/`changed` messages
  so the buttons track git state (commits, edits).
- Client (`inject.ts`): in diff mode, `changed` does not swap; it marks the diff stale
  (enables reload). Toggle off → normal swap back to the live page. Diff is produced in the
  browser: parse both versions, strip viewer nodes (`[data-vv]`), `visualDomDiff(old, new)`,
  insert the fragment into the new document, swap it in, add `.vdd-*` CSS (green added, red
  struck-through removed, yellow modified) and show "A → B" labels in the bar.
- One-shot mode has no client script, so the buttons stay greyed there.

# Tasks
1. git.ts: versions + availability; unit-ish check via CLI
2. Bundle visual-dom-diff with esbuild; serve `/__vv/*` endpoints
3. Bar buttons (icons, greyed state) + diffAvailable in websocket messages
4. Client: diff mode, stale/reload, toggle off, CSS, labels
5. Playwright tests (uncommitted, committed, no-git, stale → reload, toggle off)
6. README, version 0.2.0
