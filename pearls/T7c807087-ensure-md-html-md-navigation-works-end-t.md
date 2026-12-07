---
id: 7c807087
title: Ensure MD ↔ HTML ↔ MD navigation works end to end
tags: [vv]
status: closed
created_at: 2026-12-07T18:49:31Z
parent: 4af39998
closed_at: 2026-12-07T18:58:18Z
slug: ensure-md-html-md-navigation-works-end-t
---

# Ensure MD ↔ HTML ↔ MD navigation works end to end

## Description

Create fixtures: `a.md` linking to `b.html` and `c.md`; `b.html` linking back to `a.md`. Manual/Playwright check: click through in both directions; each new page live-reloads on change (edit c.md while viewing it); back button works. Also verify `.md` links without extension-less rewrite and anchors (#fragments) survive.
