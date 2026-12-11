# vv — Markdown and HTML viewer with live reload

`vv` serves local files on a throwaway web server and opens them in your
browser. Markdown files are rendered GitHub-style, HTML files are served
as they are, pages can link to each other in either direction, every open
page updates when its file changes, and the server exits by itself once the
last tab or window has been closed.

    vv README.md                 # this file, rendered; links to test.html below
    vv README.md test.html       # open both in separate tabs
    vv docs/manual.html index.html 8080
    vv --host 0.0.0.0 docs/index.md
    VV_HOST=192.168.1.20 vv notes.md

It merges two earlier tools, [mdv](https://github.com/hughe/mdv) (markdown viewer) and
[htv](https://github.com/hughe/htv) (HTML viewer), into one program.

## How it works

- `vv [options] <file>... [port]` starts an HTTP server on `127.0.0.1`
  (random free port by default) and opens **each** file in its own browser
  tab. Use `--host <address-or-hostname>` or the `VV_HOST` environment
  variable to listen on another interface.
- The **server root** is the enclosing git repository — the nearest
  ancestor directory containing `.git/` — so pages can reference and link
  to any file in the repo (images, CSS, other pages). If no `.git/` is
  found, vv falls back to the first file's own directory and prints a
  warning.
- URLs mirror the repo: a file at `docs/manual.md` is served at
  `/docs/manual.md`; `/` redirects to the first file you named.
- **Markdown** (`.md`, `.markdown`) is rendered GitHub-style with GFM,
  YAML front matter as a table, highlight.js code fences and Mermaid
  diagrams.
- **HTML** (`.html`, `.htm`) is served as written; a small script is
  injected at serve time (never written to disk).
- **Live reload:** each open page opens a websocket and tells the server
  which file it is viewing. The server watches only the files somebody is
  looking at; when one changes, every page viewing it fetches the new
  content and swaps it in **in place**, preserving the scroll position and
  re-running the page's scripts.
- **Navigation:** every viewed page gets a small floating bar with a
  breadcrumb (each directory is a clickable **listing page** of the
  `.md` and `.html` files there), the file's age (`Δ 5m`) and a traffic
  light that is green while live reload is connected and red when not.
  Links inside your files work too — a markdown file can link
  to an HTML page and back, because everything is served from the same
  root. `--no-chrome` turns the bar off.
- **Diff against git:** if the viewed file is tracked in git and an
  earlier version exists, the bar's **diff button** (the file icon) shows
  what changed, using [visual-dom-diff](https://github.com/Teamwork/visual-dom-diff)
  — added text is green, removed text red and struck through, modified
  text yellow. Both markdown and HTML work; markdown versions are
  rendered before comparing. Which versions are compared:
  - working copy differs from the last commit touching the file:
    `diff(working, last commit)` — labelled `HEAD → uncommitted changes`;
  - working copy is clean: `diff(last commit, the commit before it)`.
  Both buttons are always shown and greyed out when they do not apply
  (file not in git, or no earlier version). If the file changes while a
  diff is displayed, the page does **not** reload; the **reload button**
  lights up instead and re-runs the diff when clicked. Clicking the diff
  button again returns to the live page. In diff mode, use **↑** or `j`
  for the previous change, **↓** or `k` for the next, and **Space** to
  scroll down one screen. After loading or reloading a diff, navigation
  starts from the topmost visible change. If none is visible, it jumps
  to the nearest change in the requested direction.
- **External links** (absolute URLs such as `https://github.com/…` or
  `mailto:`) in both markdown and HTML pages are rewritten at serve time to
  open in a new tab (`target="_blank" rel="noopener"`); relative links stay
  in the same tab. Links that already set a `target` are left alone.
- **Multiple tabs:** any number of tabs or windows may be open. When
  every page has been gone for 3 seconds, the server exits.
- `-n` / `--no-watch` is one-shot mode: nothing is injected and the server
  exits shortly after serving the pages.

## Usage

```
vv - markdown and HTML viewer with live reload

Usage:
  vv [options] <file>... [port]

Options:
  <file>...        One or more .md, .markdown, .html or .htm files to view.
  [port]           Optional port to listen on (default: 0 = random free port)
  --host <host>    Interface address or hostname (default: VV_HOST or 127.0.0.1)
  --no-chrome      Do not inject the navigation bar
  -n, --no-watch   One-shot mode: no live reload
  -v, --version    Show version
  -h, --help       Show this help
```

## Try it out

This README is itself a viewable page. Run `vv README.md`, then click the
link to [test.html](test.html) (an HTML page with a script and a tall
section), and follow the link back here. Edit either file in your editor
to see the page update in place; open more tabs and close them to see
the server exit only when the last one goes.

## Install

    ./install.sh

Requires Node.js 18+. Symlinks `vv` into `~/.local/bin` (override with
`VV_BIN_DIR=...`).

## Notes

- The server binds to `127.0.0.1` by default and rejects any path that
  escapes the server root. Binding to a non-loopback host exposes files
  under the server root to the network.
- Set `VV_NO_OPEN=1` to skip opening a browser (used by the tests).
- Markdown pages load their CSS/JS (github-markdown-css, highlight.js,
  Mermaid) from CDNs at view time.

## Development

    npm install
    npm run build     # tsc -> dist/
    npx playwright install   # one-time
    npm test           # build + Playwright tests (headless Chromium)

Layout:

```
src/
├── index.ts   # CLI entry point and HTTP server
├── render.ts   # markdown -> GitHub-style HTML
├── chrome.ts   # navigation bar (breadcrumb, age, diff buttons) and directory listings
├── icons.ts    # inline SVG icons (from assets/)
├── links.ts    # external links open in a new tab
├── inject.ts   # the client script injected into pages (websocket, in-place swap, diff mode)
├── git.ts      # finds the two git versions to compare
├── client/vdd.ts  # browser entry for visual-dom-diff, bundled by esbuild to dist/vdd.js
├── watch.ts    # per-page file watching + exit when all pages are gone
├── root.ts     # server root discovery (git root)
└── util.ts     # path resolution, MIME types, HTML escaping
tests/
└── vv.spec.ts  # Playwright end-to-end tests
```

## License

MIT
