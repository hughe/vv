#!/usr/bin/env node
import * as http from "http";
import * as fs from "fs";
import * as fsp from "fs/promises";
import * as path from "path";
import { spawn } from "child_process";
import { findServerRoot } from "./root";
import { CLIENT_SCRIPT, injectScript } from "./inject";
import { setupWatch } from "./watch";
import { MIME_TYPES, escapeHtml, resolveUrlPath } from "./util";
import { buildPageForFile, isHtmlFile, isMarkdownFile, renderPage } from "./render";
import { findGitVersions, gitShow } from "./git";
import { externalizeLinks } from "./links";
import {
  injectChrome,
  renderChrome,
  renderDirectoryListing,
  renderListingPage,
} from "./chrome";
import type { BarState } from "./chrome";

const PROGRAM = "vv";

const USAGE = `vv - markdown and HTML viewer with live reload

Usage:
  vv [options] <file>... [port]

Options:
  <file>...        One or more .md, .markdown, .html or .htm files to view.
                   Each is opened in its own browser tab; the first one is
                   also what "/" redirects to.
  [port]           Optional port to listen on (default: 0 = random free port)
  --host <host>    Interface address or hostname to listen on
                   (default: VV_HOST or 127.0.0.1)
  --no-chrome      Do not inject the navigation bar into viewed pages
  -n, --no-watch   One-shot mode: no live reload; shut down once the pages
                   have been served
  -v, --version    Show version
  -h, --help       Show this help

By default vv runs in watch mode: every open page reloads when its file
changes, pages can link to each other (markdown to HTML and back), any
number of tabs or windows may be open, and the server shuts down once
the last one closes.

The server root is the enclosing git repository (the nearest ancestor
directory containing .git/), so pages may reference and link to any
file in the repo. If no .git/ is found, only the first file's own
directory is served and a warning is printed. Directory URLs (e.g.
/docs/) show a listing of the viewable files there.

Starts a local web server, then opens each file's URL in your browser.
`;

function getVersion(): string {
  // dist/index.js lives one level below package.json
  const pkgPath = path.join(__dirname, "..", "package.json");
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return pkg.version;
  } catch {
    return "unknown";
  }
}

function fail(message: string): never {
  console.error(`error: ${message}\n`);
  console.error(USAGE);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const files: string[] = [];
  let port: number | undefined;
  const envHost = process.env.VV_HOST?.trim();
  let host = (envHost || "127.0.0.1").replace(/^\[|\]$/g, "");
  let watch = true;
  let chrome = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === "-v" || arg === "--version") {
      console.log(`${PROGRAM} ${getVersion()}`);
      process.exit(0);
    }
    if (arg === "--host") {
      const value = argv[++i];
      if (value === undefined || value.trim() === "") {
        fail("--host requires an address or hostname");
      }
      host = value.trim().replace(/^\[|\]$/g, "");
      continue;
    }
    if (arg.startsWith("--host=")) {
      const value = arg.slice("--host=".length).trim();
      if (value === "") fail("--host requires an address or hostname");
      host = value.replace(/^\[|\]$/g, "");
      continue;
    }
    if (arg === "-n" || arg === "--no-watch") {
      watch = false;
      continue;
    }
    if (arg === "--no-chrome") {
      chrome = false;
      continue;
    }
    if (arg === "-w" || arg === "--watch") {
      watch = true;
      continue;
    }
    if (/^\d+$/.test(arg) && port === undefined) {
      const parsed = Number(arg);
      if (parsed < 0 || parsed > 65535) fail(`invalid port: ${arg}`);
      port = parsed;
      continue;
    }
    if (arg.startsWith("-")) fail(`unknown option: ${arg}`);
    files.push(arg);
  }

  if (files.length === 0) fail("no file given");
  return { files, port: port ?? 0, host, watch, chrome };
}

/** Format a listen host for use as the authority in an HTTP URL. */
function urlHost(host: string): string {
  const escaped = host.replace(/%/g, "%25");
  return escaped.includes(":") ? `[${escaped}]` : escaped;
}

function openUrl(url: string): void {
  if (process.env.VV_NO_OPEN) {
    console.log(`VV_NO_OPEN set; open manually: ${url}`);
    return;
  }
  // `open` (macOS) with fallbacks for other platforms.
  const candidates = process.platform === "darwin" ? ["open"] : ["xdg-open", "open"];
  for (const cmd of candidates) {
    try {
      const child = spawn(cmd, [url], { stdio: "ignore", detached: true });
      child.on("error", () => {
        /* try next candidate on next tick */
      });
      child.unref();
      return;
    } catch {
      /* try next */
    }
  }
  console.log(`Could not open browser automatically; please visit: ${url}`);
}

function main(): void {
  const { files, port, host, watch, chrome } = parseArgs(process.argv.slice(2));

  const absFiles = files.map((f) => path.resolve(f));
  for (const abs of absFiles) {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      fail(`file not found: ${abs}`);
    }
  }
  const first = absFiles[0];

  const { root, fallback } = findServerRoot(first);
  if (fallback) {
    console.warn(
      `warning: no .git directory found above ${first}; ` +
        `serving only from its own directory`
    );
  }
  for (const abs of absFiles.slice(1)) {
    if (!abs.startsWith(root + path.sep)) {
      console.warn(
        `warning: ${abs} is outside the server root ${root}; ` +
          `it will open but cannot be served`
      );
    }
  }

  const urlFor = (abs: string) =>
    "/" + path.relative(root, abs).split(path.sep).join("/");

  // ── state ──────────────────────────────────────────────────────────────
  // One-shot (no-watch) auto-shutdown state.
  const IDLE_SHUTDOWN_MS = 3000;
  const sockets = new Set<http.IncomingMessage["socket"]>();
  let pageServed = false;
  let shutdownTimer: NodeJS.Timeout | null = null;
  let server: http.Server;

  function shutdown(reason: string): void {
    console.log(`${PROGRAM}: ${reason}`);
    server.close(() => process.exit(0));
    // In case close callbacks never fire (lingering handles):
    setTimeout(() => process.exit(0), 1000).unref();
  }

  function maybeScheduleShutdown(): void {
    if (watch || !pageServed || sockets.size > 0 || shutdownTimer !== null) return;
    shutdownTimer = setTimeout(() => {
      shutdownTimer = null;
      if (sockets.size === 0) {
        shutdown("pages served; shutting down");
      } else {
        maybeScheduleShutdown();
      }
    }, IDLE_SHUTDOWN_MS);
  }

  /** Render one version of a file the way it would be served (no viewer chrome/script). */
  function renderVersion(filePath: string, content: string): string {
    if (isMarkdownFile(filePath)) {
      return renderPage(content, path.basename(filePath), {});
    }
    return content;
  }

  /** Bar state for a file: live client + whether a previous git version exists. */
  async function barState(filePath: string, content?: string): Promise<BarState> {
    const live = watch;
    if (!watch || fallback) return { live, diffAvailable: false };
    try {
      const working = content ?? (await fsp.readFile(filePath, "utf8"));
      const versions = await findGitVersions(root, filePath, working);
      return { live, diffAvailable: versions.available };
    } catch {
      return { live, diffAvailable: false };
    }
  }

  /** JSON for the diff client: the previous (A) and current (B) versions, both rendered. */
  async function versionsPayload(urlPathFile: string): Promise<unknown> {
    const filePath = resolveUrlPath(urlPathFile, root);
    if (filePath === null) return { available: false };
    let working: string;
    try {
      working = await fsp.readFile(filePath, "utf8");
    } catch {
      return { available: false };
    }
    const versions = await findGitVersions(root, filePath, working);
    if (!versions.available || versions.oldRev === null) return { available: false };
    const oldContent = await gitShow(root, filePath, versions.oldRev);
    if (oldContent === null) return { available: false };
    return {
      available: true,
      oldLabel: versions.oldLabel,
      newLabel: versions.newLabel,
      oldHtml: renderVersion(filePath, oldContent),
      newHtml: renderVersion(filePath, working),
    };
  }

  function sendJson(res: http.ServerResponse, payload: unknown): void {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Connection: "close" });
    res.end(JSON.stringify(payload));
  }

  function sendHtml(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    html: string
  ): void {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "close",
    });
    res.end(req.method === "HEAD" ? undefined : html);
    pageServed = true;
  }

  function send404(res: http.ServerResponse, urlPath: string, detail: string): void {
    res.writeHead(404, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "close",
    });
    res.end(
      renderListingPage(
        "404 Not Found",
        `<h1>404 Not Found</h1><p><code>${escapeHtml(urlPath)}</code> ${detail}</p><p><a href="/">Back to the first page</a></p>`,
        { script: watch ? CLIENT_SCRIPT : undefined }
      )
    );
  }

  server = http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0].split("#")[0];

    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain", Connection: "close" });
        res.end("Method Not Allowed");
        return;
      }

      // Viewer endpoints used by the diff buttons.
      if (urlPath === "/__vv/versions") {
        const q = new URL(req.url || "/", "http://x").searchParams.get("path") || "";
        sendJson(res, await versionsPayload(q));
        return;
      }
      if (urlPath === "/__vv/vdd.js") {
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", Connection: "close" });
        fs.createReadStream(path.join(__dirname, "vdd.js")).pipe(res);
        return;
      }

      // The server root itself redirects to the first file.
      if (urlPath === "/") {
        res.writeHead(302, {
          Location: encodeURI(urlFor(first)),
          "Cache-Control": "no-store",
          Connection: "close",
        });
        res.end();
        return;
      }

      const filePath = resolveUrlPath(urlPath, root);
      if (filePath === null) {
        send404(res, urlPath, "is outside the server root");
        return;
      }

      let stat: fs.Stats | null;
      try {
        stat = await fsp.stat(filePath);
      } catch {
        stat = null;
      }

      if (stat && stat.isDirectory()) {
        // Directory: a listing page (works with or without a trailing slash;
        // relative links need one, so redirect when it is missing).
        if (!urlPath.endsWith("/")) {
          res.writeHead(302, { Location: urlPath + "/", Connection: "close" });
          res.end();
          return;
        }
        sendHtml(
          req,
          res,
          renderListingPage(
            urlPath,
            renderDirectoryListing(root, filePath),
            { script: watch ? CLIENT_SCRIPT : undefined }
          )
        );
        return;
      }

      if (!stat || !stat.isFile()) {
        send404(res, urlPath, `was not found under <code>${escapeHtml(root)}</code>`);
        return;
      }

      if (isHtmlFile(filePath)) {
        const content = await fsp.readFile(filePath, "utf8");
        let body = externalizeLinks(content);
        if (watch) body = injectScript(body);
        if (chrome) body = injectChrome(body, renderChrome(root, filePath, await barState(filePath, content)));
        sendHtml(req, res, body);
        return;
      }

      if (isMarkdownFile(filePath)) {
        const page = buildPageForFile(filePath, { watch });
        const withChrome = chrome
          ? injectChrome(page, renderChrome(root, filePath, await barState(filePath)))
          : page;
        sendHtml(req, res, withChrome);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": stat.size,
        Connection: "close",
      });
      if (req.method === "HEAD") {
        res.end();
      } else {
        fs.createReadStream(filePath).pipe(res);
      }
    } catch (err) {
      console.error(err);
      res.writeHead(500, { "Content-Type": "text/plain", Connection: "close" });
      res.end("Internal Server Error");
    }
  });

  // Track open connections; when the pages are served and they all drain,
  // schedule the automatic shutdown (no-watch mode only).
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
      maybeScheduleShutdown();
    });
  });

  if (watch) {
    // WebSocket-based live reload: the injected script connects back,
    // the server watches each viewed file, and the process exits once
    // every page has been gone for 3 seconds (all tabs closed).
    setupWatch(
      server,
      root,
      (msg) => console.log(`${PROGRAM}: ${msg}`),
      async (file) => ({ diffAvailable: (await barState(file)).diffAvailable })
    );
  }

  server.on("error", (err) => {
    console.error(`error: could not listen on ${host}:${port}: ${err.message}`);
    process.exit(1);
  });

  server.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr !== null ? addr.port : port;
    const base = `http://${urlHost(host)}:${actualPort}`;
    for (const abs of absFiles) {
      console.log(
        `${PROGRAM}: serving ${path.relative(root, abs) || abs} at ${base}${encodeURI(urlFor(abs))} ` +
          `(root: ${root}; ` +
          (watch
            ? "watch mode: reloads on change, shuts down when all tabs/windows close"
            : "shuts down automatically once the pages are served") +
          "; Ctrl+C to stop)"
      );
      openUrl(`${base}${encodeURI(urlFor(abs))}`);
    }
  });

  // Ctrl+Z: with a SIGTSTP handler installed the kernel no longer stops
  // us by default, so pass the stop through: drop the handler, re-raise,
  // and put it back once the process is continued (`fg`).
  const suspend = () => {
    process.removeListener("SIGTSTP", suspend);
    process.once("SIGCONT", () => process.on("SIGTSTP", suspend));
    process.kill(process.pid, "SIGTSTP");
  };
  process.on("SIGTSTP", suspend);

  process.on("SIGINT", () => {
    console.log(`\n${PROGRAM}: shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

main();
