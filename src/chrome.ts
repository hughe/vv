import * as fs from "fs";
import * as path from "path";
import { escapeHtml } from "./util";

/** CSS + markup for the navigation bar; kept inline so it works on any page. */
const CHROME_STYLE = `<style data-vv="style">.vv-bar{position:fixed;top:8px;left:8px;z-index:2147483647;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#24292f;color:#fff;padding:6px 10px;border-radius:6px;max-width:calc(100vw - 16px);box-shadow:0 1px 4px rgba(0,0,0,.4)}.vv-bar a{color:#8ab4f8;text-decoration:none;margin-right:8px;white-space:nowrap}.vv-bar a:hover{text-decoration:underline}.vv-bar .vv-crumb{color:#bbb;margin-right:8px}.vv-bar .vv-age{margin-left:12px;padding-left:12px;border-left:1px solid #555;color:#ddd;font-variant-numeric:tabular-nums}</style>`;

const VIEWABLE = new Set([".md", ".markdown", ".html", ".htm"]);

function urlPathFor(root: string, target: string): string {
  return "/" + path.relative(root, target).split(path.sep).join("/");
}

/**
 * Build a small floating navigation bar: breadcrumb directory links (each
 * directory is a listing page) plus links to the viewable (.md/.html)
 * files sitting next to the current file, ending with the file's age
 * ("Δ 2m"), which the client script keeps up to date. Returns an HTML
 * fragment that is injected right after <body>.
 */
export function renderChrome(root: string, absFile: string): string {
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

  const siblings: string[] = [];
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(path.dirname(absFile)).sort();
  } catch {
    /* directory unreadable; no sibling links */
  }
  for (const name of entries) {
    const ext = path.extname(name).toLowerCase();
    if (!VIEWABLE.has(ext)) continue;
    const full = path.join(path.dirname(absFile), name);
    try {
      if (!fs.statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    siblings.push(
      `<a href="${encodeURI(urlPathFor(root, full))}">${escapeHtml(name)}</a>`
    );
  }

  let mtimeMs = Date.now();
  try {
    mtimeMs = fs.statSync(absFile).mtimeMs;
  } catch {
    /* keep "now" */
  }
  return `${CHROME_STYLE}<div class="vv-bar" data-vv="bar">${crumbs.join("")}${
    siblings.length ? `<span class="vv-crumb">|</span>${siblings.join("")}` : ""
  }<span class="vv-age" title="Time since the file last changed">Δ ${ageText(mtimeMs)}</span></div>`;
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
