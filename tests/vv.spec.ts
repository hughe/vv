import { test, expect } from "@playwright/test";
import { spawn, ChildProcess, execFileSync } from "child_process";
import * as http from "http";
import * as fs from "fs";
import * as fspath from "path";
import * as os from "os";

const BIN = fspath.join(__dirname, "..", "dist", "index.js");

// A valid 1x1 transparent PNG.
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

interface ServerHandle {
  proc: ChildProcess;
  url: string;
  readonly stdout: string;
  readonly stderr: string;
  exited(timeoutMs?: number): Promise<void>;
  /** Resolves true if the process is still running after the delay. */
  stillAliveAfter(ms: number): Promise<boolean>;
  kill(): void;
}

function startServer(args: string[], env: Record<string, string> = {}): Promise<ServerHandle> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [BIN, ...args], {
      env: { ...process.env, VV_NO_OPEN: "1", VV_HOST: "", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      proc.kill();
      reject(err);
    };
    const timeout = setTimeout(
      () => fail(new Error(`server did not start in time; stderr: ${stderr}`)),
      10_000
    );
    proc.stdout!.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      const m = stdout.match(/http:\/\/(?:\[[^\]]+\]|[^:/\s]+):\d+\//);
      if (m && !settled) {
        settled = true;
        clearTimeout(timeout);
        resolve({
          proc,
          url: m[0],
          get stdout() {
            return stdout;
          },
          get stderr() {
            return stderr;
          },
          exited: (timeoutMs = 15_000) =>
            new Promise((resolveExit, rejectExit) => {
              const t = setTimeout(() => rejectExit(new Error("server did not exit within timeout")), timeoutMs);
              proc.once("exit", () => { clearTimeout(t); resolveExit(); });
            }),
          stillAliveAfter: (ms) =>
            new Promise((resolveAlive) => setTimeout(() => resolveAlive(proc.exitCode === null), ms)),
          kill: () => proc.kill(),
        });
      }
    });
    proc.stderr!.on("data", (c: Buffer) => { stderr += c.toString(); });
  });
}

function makeRepo(files: Record<string, string | Buffer>, opts: { git?: boolean } = {}): string {
  const dir = fs.mkdtempSync(fspath.join(os.tmpdir(), "vv-test-"));
  if (opts.git !== false) fs.mkdirSync(fspath.join(dir, ".git"));
  for (const [rel, content] of Object.entries(files)) {
    const target = fspath.join(dir, rel);
    fs.mkdirSync(fspath.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

function httpGetRaw(port: string, rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: rawPath, method: "GET" }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

const MD_SAMPLE = `---
title: Note
tags: [a, b]
---
# Sample

| col | val |
| --- | --- |
| a   | b   |

- [x] done

\`\`\`ts
const x: number = 1;
\`\`\`

\`\`\`mermaid
graph TD
    A --> B
\`\`\`
`;

test("renders markdown GitHub-style with front matter, highlighting and mermaid", async ({ page }) => {
  const dir = makeRepo({ "doc.md": MD_SAMPLE, "pic.png": PNG_1PX });
  const server = await startServer([fspath.join(dir, "doc.md")]);
  await page.goto(server.url);
  await expect(page.locator("h1")).toHaveText("Sample");
  await expect(page.locator("table tbody tr").nth(1).locator("td")).toHaveText(["tags", "a, b"]);
  await expect(page.locator("li.task-list-item input[checked]")).toHaveCount(1);
  await expect(page.locator("pre code.hljs.language-ts")).toContainText("const");
  await expect(page.locator("pre.mermaid svg")).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveTitle("doc.md");
  await expect(page.locator(".vv-bar .vv-age")).toHaveText("Δ 0m");
  // Chrome bar is present and not written to disk.
  await expect(page.locator(".vv-bar a[href='/']")).toHaveCount(1);
  expect(fs.readFileSync(fspath.join(dir, "doc.md"), "utf8")).not.toContain("vv-bar");
  server.kill();
});

test("markdown margins match the content background in dark and light mode", async ({ page }) => {
  const dir = makeRepo({ "doc.md": "# hi" });
  const server = await startServer([fspath.join(dir, "doc.md")]);
  try {
    await page.route("https://**/*", (route) => route.abort());
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(server.url);
    for (const selector of ["body", ".markdown-body"]) {
      await expect(page.locator(selector)).toHaveCSS("background-color", "rgb(13, 17, 23)");
    }
    await page.emulateMedia({ colorScheme: "light" });
    for (const selector of ["body", ".markdown-body"]) {
      await expect(page.locator(selector)).toHaveCSS("background-color", "rgb(255, 255, 255)");
    }
  } finally {
    server.kill();
  }
});

test("--no-chrome omits the navigation bar", async ({ page }) => {
  const dir = makeRepo({ "doc.md": "# hi" });
  const server = await startServer([fspath.join(dir, "doc.md"), "--no-chrome"]);
  await page.goto(server.url);
  await expect(page.locator("h1")).toHaveText("hi");
  await expect(page.locator(".vv-bar")).toHaveCount(0);
  server.kill();
});

test("serves HTML with reload script and chrome injected, plus assets from the git root", async ({ page }) => {
  const dir = makeRepo({
    "assets/logo.png": PNG_1PX,
    "docs/deep/page.html": '<!doctype html><html><head><title>123456789012345678901234567890</title></head><body><h1 id="t">Hello vv</h1><img id="img" src="../../assets/logo.png"></body></html>',
  });
  const file = fspath.join(dir, "docs/deep/page.html");
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
  fs.utimesSync(file, fiveMinutesAgo, fiveMinutesAgo);
  const server = await startServer([file]);
  await page.goto(server.url);
  await expect(page.locator("#t")).toHaveText("Hello vv");
  await expect(page).toHaveTitle("123456789012345678901234567890");
  await expect(page.locator("[data-vv=agetext]")).toHaveText("Δ 5m");
  await expect(page.locator("[data-vv=light]")).toHaveClass(/^vv-light$/);
  // Disconnected: the light turns red.
  server.kill();
  await expect(page.locator("[data-vv=light]")).toHaveClass(/vv-off/);
  expect(await page.locator("script[data-vv]").count()).toBe(1);
  await expect(page.locator(".vv-bar a[href='/docs/']")).toHaveCount(1);
  expect(await page.locator("#img").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
  expect(fs.readFileSync(file, "utf8")).not.toContain("data-vv");
  server.kill();
});

test("navigates markdown -> HTML -> markdown via links, the bar and listings", async ({ page }) => {
  const dir = makeRepo({
    "docs/a.md": "# A\n\n[page](b.html) [md](c.md)\n",
    "docs/b.html": '<html><body><h1 id="t">B</h1><a id="back" href="a.md">back</a></body></html>',
    "docs/c.md": "# C\n",
  });
  const server = await startServer([fspath.join(dir, "docs/a.md")]);
  await page.goto(server.url);
  await page.click("text=page");
  await expect(page.locator("#t")).toHaveText("B");
  await page.click("#back");
  await expect(page.locator("h1")).toHaveText("A");
  // Bar directory crumb -> listing -> another markdown file.
  await page.click(".vv-bar a[href='/docs/']");
  await expect(page.locator("h1")).toHaveText("/docs/");
  await page.click("ul li a[href='c.md']");
  await expect(page.locator("h1")).toHaveText("C");
  await page.goBack();
  await page.click("ul li a[href='a.md']");
  await expect(page.locator("h1")).toHaveText("A");
  expect(page.url()).toMatch(/\/docs\/a\.md$/);
  server.kill();
});

test("directory listing refreshes when a file is added", async ({ page }) => {
  const dir = makeRepo({ "docs/a.md": "# A" });
  const server = await startServer([fspath.join(dir, "docs/a.md")]);
  await page.goto(server.url + "docs/");
  await expect(page.locator("h1")).toHaveText("/docs/");
  await expect(page.locator("li a[href='a.md']")).toBeVisible();
  fs.writeFileSync(fspath.join(dir, "docs/new.html"), "<html><body>new</body></html>");
  await expect(page.locator("li a[href='new.html']")).toBeVisible({ timeout: 15_000 });
  server.kill();
});

test("markdown page reloads on change; HTML swaps in place keeping scroll", async ({ page, context }) => {
  const dir = makeRepo({
    "a.md": "# one\n\nFIRST\n",
    "b.html": '<!doctype html><html><head><title>one</title></head><body><h1 id="v">one</h1><div style="height:3000px"></div><script>window.__runs=(window.__runs||0)+1</script></body></html>',
  });
  const md = fspath.join(dir, "a.md"), html = fspath.join(dir, "b.html");
  const server = await startServer([md]);
  await page.goto(server.url);
  const p2 = await context.newPage();
  await p2.goto(server.url + "b.html");
  await expect(p2.locator("#v")).toHaveText("one");

  fs.writeFileSync(md, "# two\n\nSECOND\n");
  await expect(page.locator("h1")).toHaveText("two", { timeout: 15_000 });
  await expect(page.locator("text=SECOND")).toBeVisible();

  await p2.evaluate(() => window.scrollTo(0, 1000));
  fs.writeFileSync(html, '<!doctype html><html><head><title>two</title></head><body><h1 id="v">two</h1><div style="height:3000px"></div><script>window.__runs=(window.__runs||0)+1</script></body></html>');
  await expect(p2.locator("#v")).toHaveText("two", { timeout: 15_000 });
  expect(await p2.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(900);
  expect(await p2.evaluate(() => window.__runs)).toBe(2);
  server.kill();
});

test("ignores metadata-only file events but reloads an atomic replacement", async ({ page }) => {
  const dir = makeRepo({ "doc.html": "<h1>one</h1>" });
  const file = fspath.join(dir, "doc.html");
  const timestamp = Math.floor(Date.now() / 1000);
  fs.utimesSync(file, timestamp, timestamp);
  const server = await startServer([file]);
  try {
    await page.goto(server.url);
    await expect(page.locator(".vv-bar .vv-age")).toHaveText(/^Δ \d+[mhd]$/);
    const reloadCount = () => (server.stdout.match(/file changed; reloading doc\.html/g) ?? []).length;

    fs.chmodSync(file, 0o600);
    // Give any metadata notification time to pass through the debounce window.
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(reloadCount()).toBe(0);

    const replacement = fspath.join(dir, "replacement.tmp");
    fs.writeFileSync(replacement, "<h1>two</h1>");
    fs.utimesSync(replacement, timestamp, timestamp);
    fs.renameSync(replacement, file);
    await expect(page.locator("h1")).toHaveText("two");
    expect(reloadCount()).toBe(1);
  } finally {
    server.kill();
  }
});

test("several files open in tabs; exits only when the last one closes", async ({ page, context }) => {
  const dir = makeRepo({ "a.md": "# A", "b.html": "<html><body>B</body></html>" });
  const server = await startServer([fspath.join(dir, "a.md"), fspath.join(dir, "b.html")]);
  await page.goto(server.url + "a.md");
  const p2 = await context.newPage();
  await p2.goto(server.url + "b.html");
  await expect(p2.locator("body")).toContainText("B");
  // One of two tabs closes: the server must keep running.
  await p2.close();
  expect(await server.stillAliveAfter(4000)).toBe(true);
  // A new tab opened by hand is tracked and live-reloaded.
  const p3 = await context.newPage();
  await p3.goto(server.url + "b.html");
  // Wait for the new tab to have registered itself with the server.
  await expect(p3.locator(".vv-bar .vv-age")).toHaveText(/^Δ \d+[mhd]$/);
  fs.writeFileSync(fspath.join(dir, "b.html"), "<html><body>B2</body></html>");
  await expect(p3.locator("body")).toContainText("B2", { timeout: 15_000 });
  // Last tab(s) close: the server exits.
  await page.close();
  await p3.close();
  await server.exited();
});

test("--host / VV_HOST choose the listen host and URL", async ({ page }) => {
  const dir = makeRepo({ "a.md": "# host" });
  const s1 = await startServer(["--host=127.0.0.1", fspath.join(dir, "a.md")], { VV_HOST: "localhost" });
  expect(s1.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
  s1.kill();
  const s2 = await startServer([fspath.join(dir, "a.md")], { VV_HOST: "localhost" });
  expect(s2.url).toMatch(/^http:\/\/localhost:\d+\//);
  await page.goto(s2.url);
  await expect(page.locator("h1")).toHaveText("host");
  s2.kill();
});

test("/ redirects to the first file, even from a subdirectory", async ({ page }) => {
  const dir = makeRepo({ "docs/deep/a.md": "# deep" });
  const server = await startServer([fspath.join(dir, "docs/deep/a.md"), "8123"]);
  const resp = await page.request.get(server.url, { maxRedirects: 0 });
  expect(resp.status()).toBe(302);
  expect(resp.headers()["location"]).toBe("/docs/deep/a.md");
  server.kill();
});

test("blocks requests that escape the server root", async () => {
  const parent = fs.mkdtempSync(fspath.join(os.tmpdir(), "vv-test-"));
  const dir = fspath.join(parent, "repo");
  fs.mkdirSync(fspath.join(dir, ".git"), { recursive: true });
  fs.writeFileSync(fspath.join(dir, "a.md"), "# a");
  fs.writeFileSync(fspath.join(parent, "secret.md"), "# TOP SECRET");
  const server = await startServer([fspath.join(dir, "a.md")]);
  const port = new URL(server.url).port;
  for (const raw of ["/../secret.md", "/%2e%2e/secret.md", "/..%2fsecret.md", "//../secret.md"]) {
    const r = await httpGetRaw(port, raw);
    expect(r.status, raw).toBe(404);
    expect(r.body, raw).not.toContain("TOP SECRET");
  }
  server.kill();
});

test("falls back to the file's directory (with a warning) when no .git exists", async ({ page }) => {
  const dir = makeRepo({ "sub/a.md": "# a", "sub/pic.png": PNG_1PX }, { git: false });
  const server = await startServer([fspath.join(dir, "sub/a.md")]);
  await page.goto(server.url);
  await expect(page.locator("h1")).toHaveText("a");
  expect(server.stderr).toContain("warning");
  server.kill();
});

test("one-shot mode (--no-watch) exits after serving without injecting scripts", async ({ page }) => {
  const dir = makeRepo({ "a.md": "# one-shot", "b.html": "<html><body>b</body></html>" });
  const server = await startServer([fspath.join(dir, "a.md"), fspath.join(dir, "b.html"), "-n"]);
  await page.goto(server.url);
  await expect(page.locator("h1")).toHaveText("one-shot");
  expect(await page.locator("script[data-vv]").count()).toBe(0);
  await server.exited();
});

test("--version and --help", () => {
  const v = execFileSync(process.execPath, [BIN, "--version"], { encoding: "utf8" });
  expect(v.trim()).toMatch(/^vv \d+\.\d+\.\d+$/);
  const h = execFileSync(process.execPath, [BIN, "--help"], { encoding: "utf8" });
  expect(h).toContain("Usage:");
  expect(h).toContain("VV_HOST");
  expect(h).toContain("--no-watch");
});

// ── git diff mode ──────────────────────────────────────────────────────────

function makeGitRepo(files: Record<string, string | Buffer>): string {
  const dir = makeRepo(files, { git: false });
  git(dir, "init", "-q");
  return dir;
}

function git(dir: string, ...args: string[]): void {
  execFileSync("git", ["-C", dir, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { stdio: "ignore" });
}

function write(dir: string, rel: string, content: string): void {
  fs.writeFileSync(fspath.join(dir, rel), content);
}

test("diff button: uncommitted changes vs HEAD (markdown)", async ({ page }) => {
  const dir = makeGitRepo({ "a.md": "# Title\n\nHello **world**\n\nSame text.\n" });
  git(dir, "add", "a.md");
  git(dir, "commit", "-qm", "one");
  write(dir, "a.md", "# Title\n\nHello **there**\n\nExtra line.\n\nSame text.\n");
  const server = await startServer([fspath.join(dir, "a.md")]);

  await page.goto(server.url);
  await expect(page.locator("[data-vv=diff]")).toBeEnabled();
  await expect(page.locator("[data-vv=rediff]")).toBeDisabled();

  await page.click("[data-vv=diff]");
  await expect(page.locator("[data-vv=difflabel]")).toHaveText("HEAD → uncommitted changes", { timeout: 10_000 });
  await expect(await page.locator("ins.vdd-added, .vdd-added").allTextContents()).toContain("there");
  await expect(await page.locator("del.vdd-removed, .vdd-removed").allTextContents()).toContain("world");
  // Unchanged text is still there; the bar survives for toggling off.
  await expect(page.locator("text=Same text.")).toBeVisible();
  await expect(page.locator("[data-vv=diff]")).toHaveClass(/vv-on/);
  server.kill();
});

test("diff button: both versions committed diffs HEAD against the commit before", async ({ page }) => {
  const dir = makeGitRepo({ "a.md": "# v1\n" });
  git(dir, "add", "a.md");
  git(dir, "commit", "-qm", "one");
  write(dir, "a.md", "# v2\n\nAdded\n");
  git(dir, "commit", "-qam", "two");
  const server = await startServer([fspath.join(dir, "a.md")]);
  await page.goto(server.url);
  await page.click("[data-vv=diff]");
  await expect(page.locator("[data-vv=difflabel]")).toHaveText(/^[0-9a-f]{7} → [0-9a-f]{7}$/, { timeout: 10_000 });
  await expect(await page.locator(".vdd-added").allTextContents()).toContain("Added");
  server.kill();
});

test("diff buttons are greyed out when no previous version exists", async ({ page }) => {
  const dir = makeGitRepo({ "a.md": "# only one version\n" });
  git(dir, "add", "a.md");
  git(dir, "commit", "-qm", "one");
  const server = await startServer([fspath.join(dir, "a.md")]);
  await page.goto(server.url);
  await expect(page.locator("[data-vv=diff]")).toBeDisabled();
  await expect(page.locator("[data-vv=rediff]")).toBeDisabled();
  server.kill();
  // Not a git repo at all.
  const dir2 = makeRepo({ "a.md": "# no git" }, { git: false });
  const server2 = await startServer([fspath.join(dir2, "a.md")]);
  await page.goto(server2.url);
  await expect(page.locator("[data-vv=diff]")).toBeDisabled();
  server2.kill();
});

test("diff works for HTML files too", async ({ page }) => {
  const dir = makeGitRepo({ "a.html": "<html><body><p id='p'>old</p></body></html>" });
  git(dir, "add", "a.html");
  git(dir, "commit", "-qm", "one");
  write(dir, "a.html", "<html><body><p id='p'>new</p></body></html>");
  const server = await startServer([fspath.join(dir, "a.html")]);
  await page.goto(server.url);
  await page.click("[data-vv=diff]");
  await expect(page.locator(".vdd-added")).toHaveText("new", { timeout: 10_000 });
  await expect(page.locator(".vdd-removed")).toHaveText("old");
  server.kill();
});

for (const ext of ["md", "html"]) {
  test(`diff arrows navigate visible changes and viewport gaps (${ext})`, async ({ page }) => {
    const spacer = (height: number) => `<div style="height:${height}px"></div>`;
    const doc = (word: string) => [
      spacer(150), `<p id="first">${word} alpha</p>`,
      spacer(160), `<p id="second">${word} beta</p>`,
      spacer(950), `<p id="third">${word} gamma</p>`, spacer(1000),
    ].join("\n\n");
    const file = `a.${ext}`;
    const dir = makeGitRepo({ [file]: doc("old") });
    git(dir, "add", file);
    git(dir, "commit", "-qm", "one");
    write(dir, file, doc("new"));
    const server = await startServer([fspath.join(dir, file)]);
    try {
      await page.setViewportSize({ width: 1000, height: 600 });
      await page.route("https://**/*", (route) => route.abort());
      await page.goto(server.url);
      const up = page.getByRole("button", { name: "Previous diff", includeHidden: true });
      const down = page.getByRole("button", { name: "Next diff", includeHidden: true });
      const toggle = page.locator("[data-vv=diff]");
      const reload = page.locator("[data-vv=rediff]");
      const expectJumpTo = async (id: string) => {
        const change = page.locator(`#${id} .vdd-added`);
        const bar = page.locator(".vv-bar");
        const barBottom = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
        await expect.poll(async () => (await change.boundingBox())?.y ?? Infinity).toBeLessThan(barBottom + 25);
        expect((await change.boundingBox())!.y).toBeGreaterThan(barBottom);
        await expect(page.locator(".vv-current-diff")).toHaveCount(2);
        await expect(page.locator(`#${id} .vv-current-diff`)).toHaveCount(2);
      };
      await expect(up).toBeHidden();
      await expect(down).toBeHidden();
      await toggle.click();
      await expect(page.locator("#first .vdd-added")).toBeInViewport();
      await expect(page.locator("#second .vdd-added")).toBeInViewport();
      await expect(page.locator("#first .vdd-added")).toHaveCSS("background-color", "rgb(143, 240, 164)");
      await expect(page.locator("#first .vdd-removed")).toHaveCSS("background-color", "rgb(255, 171, 174)");
      await expect(page.locator("#second .vdd-added")).toHaveCSS("background-color", "rgb(181, 242, 192)");
      await page.emulateMedia({ colorScheme: "dark", forcedColors: "active" });
      await page.addStyleTag({ content: "ins, del { background: transparent !important; color: inherit !important; }" });
      await expect(page.locator("#first .vdd-added")).toHaveCSS("background-color", "rgb(143, 240, 164)");
      await expect(page.locator("#first .vdd-removed")).toHaveCSS("background-color", "rgb(255, 171, 174)");
      await expect(page.locator("#first .vdd-added")).toHaveCSS("outline-color", "rgb(74, 155, 96)");
      await expect(page.locator("#first .vdd-removed")).toHaveCSS("outline-color", "rgb(213, 83, 98)");
      await page.emulateMedia({ colorScheme: "light", forcedColors: "none" });
      await down.click();
      await expectJumpTo("second");
      await down.click();
      await expectJumpTo("third");
      await up.click();
      await expectJumpTo("second");

      // Re-diff with both first and second visible. The old selection was second.
      await page.evaluate(() => window.scrollTo(0, 0));
      write(dir, file, doc("fresh"));
      await expect(reload).toBeEnabled();
      await reload.click();
      await expect(page.locator("#second .vdd-added")).toHaveText("fresh");
      await expect(page.locator("#first .vv-current-diff")).toHaveCount(2);
      await page.keyboard.press("k");
      await expectJumpTo("second");
      await page.keyboard.press("k");
      await expectJumpTo("third");
      await page.keyboard.press("j");
      await expectJumpTo("second");
      const beforeSpace = await page.evaluate(() => window.scrollY);
      await page.keyboard.press("Space");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(beforeSpace + 600);

      // No change in view: look for the nearest change in the requested direction.
      const scrollToGap = async () => {
        await page.evaluate(() => window.scrollTo(0, 550));
        await expect(page.locator("#second .vdd-added")).not.toBeInViewport();
        await expect(page.locator("#third .vdd-added")).not.toBeInViewport();
        await expect(page.locator(".vv-current-diff")).toHaveCount(0);
      };
      await scrollToGap();
      await down.click();
      await expectJumpTo("third");
      await scrollToGap();
      await up.click();
      await expectJumpTo("second");
      await toggle.click();
      await expect(up).toBeHidden();
      await expect(down).toBeHidden();
      await expect(page.locator(".vv-current-diff")).toHaveCount(0);
    } finally {
      server.kill();
    }
  });
}

test("diff goes stale when the file changes; reload re-diffs; toggle returns to live", async ({ page }) => {
  const dir = makeGitRepo({ "a.md": "# Title\n\nHello **world**\n" });
  git(dir, "add", "a.md");
  git(dir, "commit", "-qm", "one");
  write(dir, "a.md", "# Title\n\nHello **there**\n");
  const server = await startServer([fspath.join(dir, "a.md")]);
  await page.goto(server.url);
  await page.click("[data-vv=diff]");
  await expect(page.locator(".vdd-added")).toHaveText("there", { timeout: 10_000 });

  // Change while the diff is shown: no swap, the reload button lights up.
  write(dir, "a.md", "# Title\n\nHello **everyone**\n");
  await expect(page.locator("[data-vv=rediff]")).toBeEnabled({ timeout: 15_000 });
  await expect(page.locator("[data-vv=rediff]")).toHaveClass(/vv-stale/);
  await expect(page.locator(".vdd-added")).toHaveText("there");

  await page.click("[data-vv=rediff]");
  await expect(page.locator(".vdd-added")).toHaveText("everyone", { timeout: 10_000 });
  await expect(page.locator("[data-vv=rediff]")).toBeDisabled();

  // Toggle off: back to the live page, no diff markup.
  await page.click("[data-vv=diff]");
  await expect(page.locator(".vdd-added, .vdd-removed")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("strong")).toHaveText("everyone");
  await expect(page.locator("[data-vv=difflabel]")).toHaveText("");
  server.kill();
});

test("links outside the repo open in a new tab; relative links stay in this one", async ({ page }) => {
  const dir = makeRepo({
    "a.md": "# Links\n\n[ext](https://github.com/hughe/vv) [rel](b.html) [anchor](#links)\n",
    "b.html": '<html><body><a id="e" href="https://example.com/">e</a><a id="r" href="a.md">r</a><a id="t" href="https://example.com/" target="_top">t</a></body></html>',
  });
  const server = await startServer([fspath.join(dir, "a.md")]);
  await page.goto(server.url);
  await expect(page.locator("a[href='https://github.com/hughe/vv']")).toHaveAttribute("target", "_blank");
  await expect(page.locator("a[href='https://github.com/hughe/vv']")).toHaveAttribute("rel", /noopener/);
  await expect(page.locator("a[href='b.html']")).not.toHaveAttribute("target", /.*/);
  await expect(page.locator("a[href='#links']")).not.toHaveAttribute("target", /.*/);

  await page.goto(server.url + "b.html");
  await expect(page.locator("#e")).toHaveAttribute("target", "_blank");
  await expect(page.locator("#r")).not.toHaveAttribute("target", /.*/);
  await expect(page.locator("#t")).toHaveAttribute("target", "_top");
  // Never written to disk.
  expect(fs.readFileSync(fspath.join(dir, "b.html"), "utf8")).not.toContain("_blank");
  server.kill();
});
