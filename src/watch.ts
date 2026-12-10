import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import { WebSocketServer, WebSocket } from "ws";
import { resolveUrlPath } from "./util";

const DEBOUNCE_MS = 200; // collapse editor save bursts into one reload
const CLOSE_GRACE_MS = 3000; // allow reconnects before treating as window closed

/**
 * Set up watch mode (mdv-style, generalized to multiple pages):
 *  - a websocket server (the script injected into served pages connects
 *    back and declares which file it is viewing)
 *  - refcounted file watching per viewed file; changes push a "changed"
 *    message to the pages viewing that file
 *  - when every page has disconnected and none come back within a grace
 *    period, the process exits
 *
 * Unlike mdv, any HTML page under the server root can be viewed, so each
 * connection registers the file behind its URL and only that file is
 * watched while at least one page views it.
 */
export interface WatchHandle {
  /** Message types the server sends to pages. */
  broadcastChanged(file: string): void;
}

export function setupWatch(
  server: http.Server,
  root: string,
  log: (msg: string) => void,
  /** Extra per-file state to attach to messages sent to pages. */
  fileInfo?: (file: string) => Promise<Record<string, unknown>>
): WatchHandle {
  const wss = new WebSocketServer({ server });

  interface Client {
    ws: WebSocket;
    /** Absolute path of the file this page is viewing (after "hello"). */
    file: string | null;
  }
  const clients = new Set<Client>();
  let everConnected = false;
  let exitTimer: NodeJS.Timeout | null = null;

  function shutdown(reason: string): void {
    log(reason);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  }

  function scheduleExitCheck(): void {
    if (clients.size > 0 || !everConnected || exitTimer !== null) return;
    // All pages disconnected. A browser reload briefly closes the socket
    // before opening a new one, so wait a moment before declaring the
    // window closed. A reconnect cancels the timer.
    exitTimer = setTimeout(() => {
      exitTimer = null;
      if (clients.size === 0) {
        shutdown("browser window closed; shutting down");
      }
    }, CLOSE_GRACE_MS);
  }

  // ── file watching, refcounted per viewed file ──────────────────────────
  const watchers = new Map<string, {
    count: number;
    close: () => void;
    version?: string | null;
  }>();
  const debounce = new Map<string, NodeJS.Timeout>();

  function statPath(file: string): fs.BigIntStats | null {
    try {
      return fs.statSync(file, { bigint: true });
    } catch {
      return null;
    }
  }

  function fileVersion(stat: fs.BigIntStats): string {
    // Ignore access and metadata timestamps. Include the inode so an atomic
    // replacement is detected even if the new file preserves size and mtime.
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}`;
  }

  function trigger(file: string): void {
    if (debounce.has(file)) return;
    debounce.set(
      file,
      setTimeout(async () => {
        debounce.delete(file);
        const isDir = file.startsWith("dir:");
        const target = isDir ? file.slice(4) : file;
        const entry = watchers.get(file);
        const stat = statPath(target);
        if (!entry || !stat) return; // no viewer, or mid atomic-save rename
        if (!isDir) {
          const version = fileVersion(stat);
          if (entry.version === version) return;
          entry.version = version;
        }
        const mtimeMs = Number(stat.mtimeNs) / 1e6;
        const info = fileInfo ? await fileInfo(target) : {};
        const data = JSON.stringify({ type: "changed", mtimeMs, ...info });
        let viewers = 0;
        for (const c of clients) {
          if (c.file === target && c.ws.readyState === WebSocket.OPEN) {
            c.ws.send(data);
            viewers++;
          }
        }
        if (viewers > 0) {
          log(`file changed; reloading ${path.relative(root, file)}`);
        }
      }, DEBOUNCE_MS)
    );
  }

  function acquireWatch(file: string): void {
    const existing = watchers.get(file);
    if (existing) {
      existing.count++;
      return;
    }
    const stat = statPath(file);
    const closers: Array<() => void> = [];
    // Watch the file itself...
    try {
      const w = fs.watch(file);
      w.on("change", () => trigger(file));
      w.on("error", () => {
        /* file may be replaced atomically; the directory watch covers it */
      });
      closers.push(() => w.close());
    } catch {
      /* file may not exist yet; the directory watch covers it */
    }
    // ...and its directory: many editors replace files atomically
    // (write temp + rename), which invalidates a plain file watch.
    try {
      const dw = fs.watch(path.dirname(file), (_event, filename) => {
        if (filename === path.basename(file)) trigger(file);
      });
      dw.on("error", () => {
        /* ignore */
      });
      closers.push(() => dw.close());
    } catch {
      /* ignore */
    }
    watchers.set(file, {
      count: 1,
      close: () => closers.forEach((c) => c()),
      version: stat ? fileVersion(stat) : null,
    });
  }

  function releaseWatch(file: string): void {
    const entry = watchers.get(file);
    if (!entry) return;
    entry.count--;
    if (entry.count === 0) {
      entry.close();
      watchers.delete(file);
      clearTimeout(debounce.get(file));
      debounce.delete(file);
    }
  }

  // Directory listings are pages too: a client whose path ends in "/"
  // is viewing a directory, so watch the directory itself for
  // added/removed entries (the per-file watcher above only fires for
  // one named file).
  function acquireDirWatch(dir: string): void {
    const key = "dir:" + dir;
    if (watchers.has(key)) {
      watchers.get(key)!.count++;
      return;
    }
    let w: fs.FSWatcher | null = null;
    try {
      w = fs.watch(dir, () => trigger(key));
      w.on("error", () => {
        /* ignore */
      });
    } catch {
      /* ignore */
    }
    watchers.set(key, { count: 1, close: () => w?.close() });
  }

  // ── connections ────────────────────────────────────────────────────────
  wss.on("connection", (ws) => {
    everConnected = true;
    if (exitTimer !== null) {
      clearTimeout(exitTimer);
      exitTimer = null;
    }
    const client: Client = { ws, file: null };
    clients.add(client);

    ws.on("message", (raw) => {
      void (async () => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type !== "hello" || typeof msg.path !== "string") return;
        const file = resolveUrlPath(msg.path.split("?")[0], root);
        if (!file) return;
        if (client.file !== file) {
          if (client.file !== null) releaseWatch(client.file);
          client.file = file;
          // A trailing slash (or the bare root) names a directory listing.
          let isDir = false;
          try {
            isDir = fs.statSync(file).isDirectory();
          } catch {
            /* not a directory (or missing); treat as a file */
          }
          if (isDir) acquireDirWatch(file);
          else acquireWatch(file);
        }
        const stat = statPath(file);
        if (stat && ws.readyState === WebSocket.OPEN) {
          const mtimeMs = Number(stat.mtimeNs) / 1e6;
          const info = fileInfo ? await fileInfo(file) : {};
          if (client.file === file && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ready", mtimeMs, ...info }));
          }
        }
      } catch {
        /* ignore malformed messages */
      }
      })();
    });

    ws.on("close", () => {
      clients.delete(client);
      if (client.file !== null) {
        let isDir = false;
        try {
          isDir = fs.statSync(client.file).isDirectory();
        } catch {
          /* ignore */
        }
        releaseWatch(isDir ? "dir:" + client.file : client.file);
      }
      scheduleExitCheck();
    });
    ws.on("error", () => {
      /* ignore; close will follow */
    });
  });
  return {
    broadcastChanged: (file: string) => trigger(file),
  };
}
