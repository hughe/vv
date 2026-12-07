import * as fs from "fs";
import * as path from "path";
import { escapeHtml } from "./util";

/** CSS + markup for the navigation bar; kept inline so it works on any page. */

const VIEWABLE = new Set([".md", ".markdown", ".html", ".htm"]);

function urlPathFor(root: string, target: string): string {
  return "/" + path.relative(root, target).split(path.sep).join("/");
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
<style>body{box-sizing:border-box;margin:0;padding:32px;background:#fff}.markdown-body{max-width:980px;margin:0 auto;padding:32px}</style>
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
