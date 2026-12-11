// Inline icons for the navigation bar (SVG Repo, see assets/).
const DIFF_PATHS = `<path d="M8.5 6.25a.75.75 0 00-1.5 0V7.5H5.75a.75.75 0 000 1.5H7v1.25a.75.75 0 001.5 0V9h1.25a.75.75 0 000-1.5H8.5V6.25zM5.75 11.5a.75.75 0 000 1.5h4a.75.75 0 000-1.5h-4z"/>
<path fill-rule="evenodd" d="M1 2.25A2.25 2.25 0 013.25 0h6.293c.331 0 .65.132.884.366l4.207 4.207c.234.235.366.553.366.884v8.293A2.25 2.25 0 0112.75 16h-9.5A2.25 2.25 0 011 13.75V2.25zm2.25-.75a.75.75 0 00-.75.75v11.5c0 .414.336.75.75.75h9.5a.75.75 0 00.75-.75V6H9.75A.75.75 0 019 5.25V1.5H3.25zm7.25 1.06l1.94 1.94H10.5V2.56z" clip-rule="evenodd"/>`; const RELOAD_PATHS = `<path d="M4,13 C4,17.4183 7.58172,21 12,21 C16.4183,21 20,17.4183 20,13 C20,8.58172 16.4183,5 12,5 C10.4407,5 8.98566,5.44609 7.75543,6.21762" id="Path" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round"> </path><path d="M9.2384,1.89795 L7.49856,5.83917 C7.27552,6.34441 7.50429,6.9348 8.00954,7.15784 L11.9508,8.89768" id="Path" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round"> </path>`; export const DIFF_ICON = `<svg class="vv-icon" width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">${DIFF_PATHS}</svg>`;
export const RELOAD_ICON = `<svg class="vv-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">${RELOAD_PATHS}</svg>`;

function chevron(path: string): string {
  return `<svg class="vv-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export const UP_ICON = chevron("M6 15l6-6 6 6");
export const DOWN_ICON = chevron("M6 9l6 6 6-6");
