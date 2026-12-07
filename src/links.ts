/**
 * Make links that leave the server (absolute URLs such as https://github.com/
 * or mailto:) open in a new tab or window, by adding target="_blank" (and
 * rel="noopener" for safety) to anchors that do not already set a target.
 * Relative links keep navigating in the same tab, so md <-> html navigation
 * and the live-reload websocket stay intact.
 */
export function externalizeLinks(html: string): string {
  return html.replace(/<a\b([^>]*)>/gi, (match, attrs: string) => {
    const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const url = href ? (href[2] ?? href[3] ?? href[4] ?? "") : "";
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return match; // relative or none
    if (/\btarget\s*=/i.test(attrs)) return match; // author decided
    let next = attrs.replace(/\brel\s*=\s*("([^"]*)"|'([^']*)')/i, (_m, _q, dq, sq) => {
      const value = (dq ?? sq ?? "").split(/\s+/).filter(Boolean);
      if (!value.includes("noopener")) value.push("noopener");
      return `rel="${value.join(" ")}"`;
    });
    if (!/\brel\s*=/i.test(next)) next += ' rel="noopener"';
    return `<a${next} target="_blank">`;
  });
}
