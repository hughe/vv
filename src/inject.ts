/**
 * The script injected into viewed pages (watch mode only).
 *
 * - Opens a websocket back to the server and declares which file the
 *   page is viewing ("hello"). The server returns its modification time
 *   and whether a previous git version exists to diff against, watches
 *   the file, and sends {changed} when it changes on disk.
 * - Keeps the page title as the document's own and updates the
 *   navigation bar's age field ("Δ 5m") and the traffic light next to
 *   it (green while the websocket is connected, red otherwise).
 * - On change, fetches the new HTML and swaps it in place (replacing
 *   documentElement), preserving the scroll position. Scripts adopted
 *   from a DOMParser document never execute, so they are recreated.
 * - Diff mode: the bar's diff button loads the previous git version and
 *   the current one (rendered the same way) from /__vv/versions, diffs
 *   them with visual-dom-diff (/__vv/vdd.js) in the browser and shows the
 *   result. While a diff is shown, file changes do not swap the page;
 *   they mark the diff stale and enable the reload button, which re-diffs.
 *   The arrow buttons navigate the rendered changes. Toggling the diff
 *   button off swaps back to the live page.
 * - If the socket drops (e.g. server restarted), reconnects and retries,
 *   re-sending the "hello" after each reconnect.
 * - When every page has disconnected for 3 seconds the server exits
 *   (all tabs/windows were closed).
 *
 * Constraints: this runs as an inline <script>, so the source must not
 * contain "</script>", and it is embedded in a TypeScript template
 * literal, so it must not contain backticks or "${".
 */
export const CLIENT_SCRIPT = `
(function () {
  "use strict";
  if (window.__vvActive) return;
  window.__vvActive = true;

  var swapping = false;
  var socketOpen = false;
  var changedAt = Date.now();
  var originalTitle = document.title;

  var diffMode = false;     // a diff is (being) displayed
  var diffStale = false;    // the file changed while the diff is displayed
  var diffAvailable = false; // a previous git version exists
  var diffLabel = "";
  var currentDiff = null;

  function ageText() {
    var minutes = Math.max(0, Math.floor((Date.now() - changedAt) / 60000));
    if (minutes < 60) return minutes + "m";
    if (minutes < 1440) return Math.floor(minutes / 60) + "h";
    return Math.floor(minutes / 1440) + "d";
  }

  function q(name) { return document.querySelector('[data-vv="' + name + '"]'); }

  function updateTitle() {
    document.title = originalTitle;
    var age = q("agetext");
    if (age) age.textContent = "\\u0394 " + ageText();
    var light = q("light");
    if (light) light.className = socketOpen ? "vv-light" : "vv-light vv-off";
  }

  /** Reflect the diff state in the bar's buttons. */
  function applyState() {
    var d = q("diff"), r = q("rediff"), l = q("difflabel");
    if (!d || !r || !l) return;
    d.disabled = !diffAvailable;
    d.classList.toggle("vv-on", diffMode);
    d.setAttribute("aria-pressed", diffMode ? "true" : "false");
    r.disabled = !(diffMode && diffStale);
    r.classList.toggle("vv-stale", diffMode && diffStale);
    l.textContent = diffMode ? diffLabel : "";
    var arrows = [q("prevdiff"), q("nextdiff")];
    for (var i = 0; i < arrows.length; i++) {
      if (!arrows[i]) continue;
      arrows[i].hidden = !diffMode;
      arrows[i].disabled = swapping;
    }
  }

  /** Replace the document with a parsed one, re-running its scripts. */
  function adopt(doc) {
    var x = window.scrollX;
    var y = window.scrollY;
    originalTitle = doc.title;
    selectDiff(null);
    document.replaceChild(doc.documentElement, document.documentElement);
    // Recreate scripts so they execute again (adopted scripts do not).
    // Our own injected script is skipped; its socket stays connected.
    var scripts = document.querySelectorAll("script:not([data-vv])");
    for (var i = 0; i < scripts.length; i++) {
      var s = scripts[i];
      if (!s.parentNode) continue;
      var n = document.createElement("script");
      for (var j = 0; j < s.attributes.length; j++) {
        n.setAttribute(s.attributes[j].name, s.attributes[j].value);
      }
      n.async = false;
      n.textContent = s.textContent;
      s.parentNode.replaceChild(n, s);
    }
    window.scrollTo({ left: x, top: y, behavior: "instant" });
    refreshDiffSelection();
    updateTitle();
    applyState();
  }

  function fetchHtml(url) {
    return fetch(url, { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      });
  }

  // A swap requested while another is running is queued, never dropped.
  var pendingSwap = false;

  function swap() {
    if (swapping) { pendingSwap = true; return; }
    swapping = true;
    fetchHtml(location.href)
      .then(function (html) { adopt(new DOMParser().parseFromString(html, "text/html")); })
      .catch(function () { /* e.g. file briefly missing during atomic save */ })
      .then(function () {
        swapping = false;
        if (pendingSwap) { pendingSwap = false; if (!diffMode) swap(); }
      });
  }

  /** Run fn once no swap/diff is in flight (queueing it meanwhile). */
  function whenIdle(fn) {
    if (!swapping) return fn();
    var timer = setInterval(function () {
      if (swapping) return;
      clearInterval(timer);
      fn();
    }, 50);
  }

  // ── diff mode ───────────────────────────────────────────────────────────
  function loadDiffLib() {
    if (window.VDD) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/__vv/vdd.js";
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("could not load diff library")); };
      document.head.appendChild(s);
    });
  }

  /** Remove everything the viewer added (bar, style, script) from a doc. */
  function strip(doc) {
    var nodes = doc.querySelectorAll("[data-vv]");
    for (var i = 0; i < nodes.length; i++) nodes[i].parentNode.removeChild(nodes[i]);
    return doc;
  }

  function diffStops() {
    var changes = document.querySelectorAll(".vdd-added, .vdd-removed, .vdd-modified");
    var stops = [];
    for (var i = 0; i < changes.length; i++) {
      var el = changes[i];
      // An added or removed subtree is a single change.
      if (el.parentElement.closest(".vdd-added, .vdd-removed")) continue;
      var rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(el).visibility !== "visible") continue;
      var top = rect.top, bottom = rect.bottom, pair = null;
      // A text replacement is emitted as adjacent deletion and insertion.
      if (el.matches("del.vdd-removed") && el.nextSibling === changes[i + 1] &&
          changes[i + 1].matches("ins.vdd-added")) {
        pair = changes[++i];
        var inserted = pair.getBoundingClientRect();
        if (inserted.width && inserted.height) {
          top = Math.min(top, inserted.top);
          bottom = Math.max(bottom, inserted.bottom);
        }
      }
      stops.push({ el: el, pair: pair, top: top, bottom: bottom });
    }
    return stops.sort(function (a, b) { return a.top - b.top; });
  }

  function selectDiff(stop) {
    if (currentDiff && stop && currentDiff.el === stop.el && currentDiff.pair === stop.pair) return;
    if (currentDiff) {
      currentDiff.el.classList.remove("vv-current-diff");
      if (currentDiff.pair) currentDiff.pair.classList.remove("vv-current-diff");
    }
    currentDiff = stop;
    if (stop) {
      stop.el.classList.add("vv-current-diff");
      if (stop.pair) stop.pair.classList.add("vv-current-diff");
    }
  }

  function selectedIndex(stops) {
    function visible(stop) { return stop.bottom > 0 && stop.top < window.innerHeight; }
    var index = currentDiff ? stops.findIndex(function (stop) {
      return stop.el === currentDiff.el && visible(stop);
    }) : -1;
    return index < 0 ? stops.findIndex(visible) : index;
  }

  function refreshDiffSelection() {
    if (!diffMode) return;
    var stops = diffStops();
    selectDiff(stops[selectedIndex(stops)] || null);
  }

  var selectionFrame = 0;
  function scheduleDiffSelection() {
    if (!diffMode || selectionFrame) return;
    selectionFrame = requestAnimationFrame(function () {
      selectionFrame = 0;
      refreshDiffSelection();
    });
  }
  window.addEventListener("scroll", scheduleDiffSelection, { passive: true });
  window.addEventListener("resize", scheduleDiffSelection);
  document.addEventListener("load", scheduleDiffSelection, true);

  function goToDiff(direction) {
    var stops = diffStops();
    var index = selectedIndex(stops);
    var target;
    if (index >= 0) {
      target = stops[index + direction];
    } else if (direction > 0) {
      target = stops.find(function (stop) { return stop.top >= window.innerHeight; });
    } else {
      for (var j = stops.length - 1; j >= 0; j--) {
        if (stops[j].bottom <= 0) { target = stops[j]; break; }
      }
    }
    if (!target) return;
    selectDiff(target);
    var bar = q("bar");
    var offset = bar ? bar.getBoundingClientRect().bottom + 8 : 0;
    window.scrollBy({ top: target.top - offset, behavior: "instant" });
  }

  function showDiff() {
    if (swapping) { whenIdle(showDiff); return; }
    swapping = true;
    diffStale = false;
    applyState();
    var barHtml = "";
    var style = document.querySelector('[data-vv="style"]');
    var bar = document.querySelector(".vv-bar");
    if (style) barHtml += style.outerHTML;
    if (bar) barHtml += bar.outerHTML;
    loadDiffLib()
      .then(function () {
        return fetch("/__vv/versions?path=" + encodeURIComponent(location.pathname), { cache: "no-store" });
      })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.available) {
          selectDiff(null);
          diffMode = false;
          diffAvailable = false;
          return;
        }
        var oldDoc = strip(new DOMParser().parseFromString(d.oldHtml, "text/html"));
        var newDoc = strip(new DOMParser().parseFromString(d.newHtml, "text/html"));
        var out = window.VDD.visualDomDiff(oldDoc.body, newDoc.body);
        var body = newDoc.body;
        while (body.firstChild) body.removeChild(body.firstChild);
        body.appendChild(out);
        // Carry the bar over so the diff can be switched off again.
        body.insertAdjacentHTML("afterbegin", barHtml);
        diffLabel = d.oldLabel + " \\u2192 " + d.newLabel;
        diffMode = true;
        adopt(newDoc);
      })
      .catch(function (err) { console.error("vv diff:", err); })
      .then(function () { swapping = false; applyState(); });
  }

  function exitDiff() {
    diffMode = false;
    diffStale = false;
    selectDiff(null);
    applyState();
    whenIdle(swap);
  }


  function connect() {
    var proto = location.protocol === "https:" ? "wss:" : "ws:";
    var ws = new WebSocket(proto + "//" + location.host);
    ws.onopen = function () {
      socketOpen = true;
      updateTitle();
      ws.send(JSON.stringify({ type: "hello", path: location.pathname }));
    };
    ws.onmessage = function (e) {
      try {
        var d = JSON.parse(e.data);
        if (d && typeof d.mtimeMs === "number") {
          changedAt = d.mtimeMs;
          updateTitle();
        }
        if (d && typeof d.diffAvailable === "boolean") {
          diffAvailable = d.diffAvailable;
          if (!diffAvailable && diffMode) exitDiff();
          applyState();
        }
        if (d && d.type === "changed") {
          if (diffMode) { diffStale = true; applyState(); }
          else swap();
        }
      } catch (err) { /* ignore */ }
    };
    ws.onclose = function () {
      socketOpen = false;
      updateTitle();
      // Server gone or connection dropped; retry in case it restarts.
      setTimeout(connect, 1000);
    };
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target;
    while (t && t !== document && !(t.getAttribute && t.hasAttribute("data-vv"))) t = t.parentNode;
    if (!t || t === document) return;
    var name = t.getAttribute("data-vv");
    if (name === "diff" && !t.disabled) {
      if (diffMode) exitDiff();
      else showDiff();
    }
    if (name === "rediff" && !t.disabled) showDiff();
    if (diffMode && !t.disabled && (name === "prevdiff" || name === "nextdiff")) {
      goToDiff(name === "nextdiff" ? 1 : -1);
    }
  });

  document.addEventListener("keydown", function (ev) {
    if (!diffMode || swapping || ev.defaultPrevented || ev.isComposing ||
        ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    var el = ev.target;
    if (el.isContentEditable || (el.closest && el.closest("input, textarea, select, [role=textbox]"))) return;
    if (ev.key === "j" || ev.key === "k") {
      ev.preventDefault();
      goToDiff(ev.key === "k" ? 1 : -1);
    } else if (ev.key === " ") {
      // Leave Space alone on the viewed page's own interactive controls.
      if (el.closest && el.closest("button, summary, [role=button]") && !el.closest('[data-vv="bar"]')) return;
      ev.preventDefault();
      selectDiff(null);
      window.scrollBy({ top: window.innerHeight, behavior: "instant" });
      scheduleDiffSelection();
    }
  });

  window.__vvState = function () {
    return { swapping: swapping, pendingSwap: pendingSwap, diffMode: diffMode, diffStale: diffStale, diffAvailable: diffAvailable };
  };

  updateTitle();
  setInterval(updateTitle, 1000);
  applyState();
  connect();
})();
`;

/**
 * Inject the reload script into an HTML document without changing the
 * file on disk. Inserted before the last </body> (or </html>, or at the
 * end for malformed documents). The data-vv attribute marks it so the
 * swap logic can recognize and skip it.
 */
export function injectScript(html: string): string {
  const tag = `<script data-vv="1">${CLIENT_SCRIPT}</script>`;
  const lower = html.toLowerCase();

  const bodyClose = lower.lastIndexOf("</body>");
  if (bodyClose !== -1) {
    return html.slice(0, bodyClose) + tag + html.slice(bodyClose);
  }
  const htmlClose = lower.lastIndexOf("</html>");
  if (htmlClose !== -1) {
    return html.slice(0, htmlClose) + tag + html.slice(htmlClose);
  }
  return html + tag;
}
