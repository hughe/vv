import * as fs from "fs";
import * as path from "path";
import { escapeHtml } from "./util";
import { DIFF_ICON, RELOAD_ICON, UP_ICON, DOWN_ICON } from "./icons";

export interface BarState {
  /** Diff against the previous git version is possible. */
  diffAvailable: boolean;
  /** The page has the live-reload client script (watch mode). */
  live: boolean;
}

/** CSS + markup for the navigation bar; kept inline so it works on any page. */
const CHROME_STYLE = `<style data-vv="style">.vv-bar{position:fixed;top:8px;left:8px;z-index:2147483647;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#24292f;color:#fff;padding:6px 10px;border-radius:6px;max-width:calc(100vw - 16px);box-shadow:0 1px 4px rgba(0,0,0,.4)}.vv-bar a{color:#8ab4f8;text-decoration:none;margin-right:8px;white-space:nowrap}.vv-bar a:hover{text-decoration:underline}.vv-bar .vv-crumb{color:#bbb;margin-right:8px}.vv-bar .vv-age{margin-left:12px;padding-left:12px;border-left:1px solid #555;color:#ddd;font-variant-numeric:tabular-nums}.vv-bar .vv-light{display:inline-block;width:10px;height:10px;border-radius:50%;margin-left:7px;vertical-align:-1px;background:#2ecc40;box-shadow:0 0 0 1px rgba(0,0,0,.25)}.vv-bar .vv-light.vv-off{background:#ff4136}.vv-bar .vv-btn{appearance:none;-webkit-appearance:none;border:0;background:transparent;color:#fff;padding:0;margin:0 0 0 8px;width:18px;height:18px;line-height:1;vertical-align:middle;cursor:pointer;display:inline-flex;align-items:center}.vv-bar .vv-btn:first-of-type{width:30px;justify-content:flex-end;margin-left:12px;padding-left:12px;border-left:1px solid #555}.vv-bar .vv-btn svg{width:18px;height:18px;flex:none;display:block}.vv-bar .vv-btn+.vv-btn{margin-left:4px}.vv-bar .vv-btn:disabled{opacity:.35;cursor:default}.vv-bar .vv-btn.vv-on{color:#8ab4f8}.vv-bar .vv-btn.vv-stale{color:#f0b72f}.vv-bar .vv-label{margin-left:6px;color:#ddd;font-size:12px;vertical-align:middle}
.vv-bar .vv-btn[hidden]{display:none}
/* Diff colors convey meaning; keep them when a reader theme overrides ordinary page colors. */
:is(.vdd-added,.vdd-removed,.vdd-modified){color-scheme:only light;forced-color-adjust:none;background-color:var(--vv-diff-fill)!important;color:var(--vv-diff-text,#1f2328)!important}
ins.vdd-added{text-decoration:none}del.vdd-removed{--vv-diff-text:#8a1c1c}
.vdd-added{--vv-diff-fill:#b5f2c0;--vv-diff-edge:#4a9b60}.vdd-removed{--vv-diff-fill:#fbc2c4;--vv-diff-edge:#d55362}.vdd-modified{--vv-diff-fill:#fff1b8;--vv-diff-edge:#a88623}
.vdd-added.vv-current-diff{--vv-diff-fill:#8ff0a4}.vdd-removed.vv-current-diff{--vv-diff-fill:#ffabae}.vdd-modified.vv-current-diff{--vv-diff-fill:#ffe47a}.vv-current-diff{outline:1px solid var(--vv-diff-edge)}</style>`;

const VIEWABLE = new Set([".md", ".markdown", ".html", ".htm"]);

function urlPathFor(root: string, target: string): string {
  return "/" + path.relative(root, target).split(path.sep).join("/");
}

/**
 * Build a small floating navigation bar: breadcrumb directory links (each
 * directory is a listing page of the files there), ending with the file's age
 * ("Δ 2m") and a green/red traffic light for the live-reload connection,
 * both kept up to date by the client script. Returns an HTML
 * fragment that is injected right after <body>.
 */
export function renderChrome(root: string, absFile: string, state: BarState): string {
  const rel = path.relative(root, absFile);
  const parts = rel.split(path.sep);
  const crumbs: string[] = [];
  let dir = root;
  crumbs.push(`<a href="/">/</a>`);
  for (const seg of parts.slice(0, -1)) {
    dir = path.join(dir, seg);
    crumbs.push(
      `<a href="${encodeURI(urlPathFor(root, dir))}/">${escapeHtml(seg)}</a>/`
    );
  }
  crumbs.push(`<span class="vv-crumb">${escapeHtml(parts[parts.length - 1])}</span>`);

  let mtimeMs = Date.now();
  try {
    mtimeMs = fs.statSync(absFile).mtimeMs;
  } catch {
    /* keep "now" */
  }
  return `${CHROME_STYLE}<div class="vv-bar" data-vv="bar">${crumbs.join("")}<span class="vv-age" title="Time since the file last changed"><span data-vv="agetext">Δ ${ageText(mtimeMs)}</span><span class="vv-light vv-off" data-vv="light"></span></span>${
    renderBarButtons(state)
  }<span class="vv-label" data-vv="difflabel"></span></div>`;
}

/** The diff toggle and reload are always shown; navigation is only shown in diff mode. */
export function renderBarButtons(state: BarState): string {
  const diffOn = state.live && state.diffAvailable;
  return (
    `<button type="button" class="vv-btn" data-vv="diff" title="Show changes against the previous committed version"` +
    (diffOn ? "" : " disabled") +
    ` aria-pressed="false">${DIFF_ICON}</button>` +
    `<button type="button" class="vv-btn" data-vv="rediff" title="Reload the diff (the file changed)" disabled` +
    `>${RELOAD_ICON}</button>` +
    `<button type="button" class="vv-btn" data-vv="prevdiff" title="Previous diff (J)" aria-label="Previous diff" aria-keyshortcuts="J" hidden>${UP_ICON}</button>` +
    `<button type="button" class="vv-btn" data-vv="nextdiff" title="Next diff (K)" aria-label="Next diff" aria-keyshortcuts="K" hidden>${DOWN_ICON}</button>`
  );
}

/** "5m", "3h", "2d" — whole minutes/hours/days since mtimeMs. */
export function ageText(mtimeMs: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - mtimeMs) / 60000));
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h";
  return Math.floor(minutes / 1440) + "d";
}

/** Insert the chrome fragment right after the opening <body> tag (or at the start). */
export function injectChrome(html: string, chrome: string): string {
  const m = /<body[^>]*>/i.exec(html);
  if (m) {
    const at = m.index + m[0].length;
    return html.slice(0, at) + chrome + html.slice(at);
  }
  return chrome + html;
}

/** A GitHub-styled page for directory listings and errors. */
export function renderListingPage(
  title: string,
  bodyHtml: string,
  opts: { watch?: boolean; script?: string } = {}
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/github-markdown-css/5.8.1/github-markdown.min.css">
<style>body{box-sizing:border-box;margin:0;padding:32px;background:#fff}.markdown-body{max-width:980px;margin:0 auto;padding:32px}${CHROME_STYLE}</style>
</head>
<body>
<div class="markdown-body">
${bodyHtml}
</div>
${opts.script ? `<script data-vv="1">${opts.script}</script>` : ""}
</body>
</html>
`;
}

/** Directory listing: subdirectories first, then viewable files, then the rest. */
export function renderDirectoryListing(root: string, dir: string): string {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return `<h1>404 Not Found</h1><p>${escapeHtml(path.relative(root, dir) || "/")} could not be read.</p>`;
  }
  const visible = entries.filter((e) => !e.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name, "en"));
  const link = (name: string, suffix: string) =>
    `<a href="${encodeURI(name)}${suffix}">${escapeHtml(name)}${suffix}</a>`;
  const rows = [
    ...visible.filter((e) => e.isDirectory()).map((e) => `<li>${link(e.name, "/")}</li>`),
    ...visible
      .filter((e) => e.isFile() && VIEWABLE.has(path.extname(e.name).toLowerCase()))
      .map((e) => `<li>${link(e.name, "")}</li>`),
    ...visible
      .filter((e) => e.isFile() && !VIEWABLE.has(path.extname(e.name).toLowerCase()))
      .map((e) => `<li>${link(e.name, "")}</li>`),
  ].join("\n");
  const relDir = path.relative(root, dir).split(path.sep).join("/");
  const parent = relDir === "" ? "" : `<p><a href="..">..</a></p>`;
  return (
    `<h1>${escapeHtml(relDir === "" ? "/" : "/" + relDir + "/")}</h1>${parent}<ul>\n${rows}\n</ul>`
  );
}
