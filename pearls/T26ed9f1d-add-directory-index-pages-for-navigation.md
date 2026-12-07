---
id: 26ed9f1d
title: Add directory index pages for navigation
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:31Z
parent: 4af39998
closed_at: 2026-12-07T18:52:55Z
slug: add-directory-index-pages-for-navigation
---

# Add directory index pages for navigation

## Description

When a URL resolves to a directory, render a small GitHub-styled HTML page: breadcrumb path, a table of entries (directories, then `.md`/`.html` files, then other files) as links, ".." parent link. Inject the reload script so the listing refreshes. Add a lightweight header bar injected into rendered markdown and HTML pages (optional `--no-chrome` to disable) showing the breadcrumb to the file and links to sibling `.md`/`.html` files, so you can hop MD ↔ HTML without editing links.
