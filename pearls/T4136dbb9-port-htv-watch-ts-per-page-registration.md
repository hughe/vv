---
id: 4136dbb9
title: "Port htv watch.ts: per-page registration, refcounted watchers, exit when
  all pages gone"
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:30Z
parent: 4af39998
closed_at: 2026-12-07T18:52:55Z
slug: port-htv-watch-ts-per-page-registration
---

# Port htv watch.ts: per-page registration, refcounted watchers, exit when all pages gone

## Description

Copy htv/src/watch.ts to vv/src/watch.ts unchanged in behaviour: WebSocketServer on the http server; each client sends hello with its path; refcounted fs.watch per viewed file (+ its directory); debounce 200ms; on change broadcast `{type:"changed", mtimeMs}` to viewers of that file; when all clients disconnect for 3s → exit. Confirm both the md reload script and the html swap script work against it (both send hello + react to changed). Also make the directory-listing page re-render when files are added/removed (watch its directory while a client is viewing it).
