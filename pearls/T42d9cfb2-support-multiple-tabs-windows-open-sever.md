---
id: 42d9cfb2
title: "Support multiple tabs/windows: open several files, exit only when all
  are closed"
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:32Z
parent: 4af39998
closed_at: 2026-12-07T18:58:19Z
slug: support-multiple-tabs-windows-open-sever
---

# Support multiple tabs/windows: open several files, exit only when all are closed

## Description

`vv a.md b.html` opens both in separate tabs. Playwright test with two pages: both load, both reload on their own file change, closing ONE tab does NOT exit the server (wait >3s, server still alive), closing the last tab exits. Also test opening a third tab by hand (page.goto to the second file) and that watchers are released (no "file changed" logs for files nobody is viewing).
