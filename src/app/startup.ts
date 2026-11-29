import type { StartupPage } from '@/types/bindings/StartupPage';

/**
 * The page last shown is kept by the web view: a convenience that may be lost without harm, like the state of
 * the sidebar. The choice of the startup page itself is a setting stored by the native core.
 */
export const LAST_PAGE_KEY = 'archive.lastPage';
const PATH_MAX = 2048;

const PAGES: Record<Exclude<StartupPage, 'last_page'>, string> = {
  overview: '/',
  library: '/library',
  notes: '/notes',
};

/** A path of the application (with its query string), never an address elsewhere nor a development page. */
function isAppPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.startsWith('/dev/') &&
    path.length <= PATH_MAX
  );
}

/** Remembers the page shown, for the “last page” startup choice. */
export function rememberPage(path: string): void {
  if (!isAppPath(path)) {
    return;
  }
  try {
    localStorage.setItem(LAST_PAGE_KEY, path);
  } catch {
    // Storage full or unavailable: there is simply nothing to resume next time.
  }
}

export function rememberedPage(): string | null {
  try {
    const path = localStorage.getItem(LAST_PAGE_KEY);
    return isAppPath(path) ? path : null;
  } catch {
    return null;
  }
}

/** The path the application opens on (specification §15.1). */
export function startupPath(page: StartupPage): string {
  return page === 'last_page' ? (rememberedPage() ?? '/') : PAGES[page];
}

/**
 * Called before the router reads the address: puts the startup page in it, unless the address already names a
 * page (a reload of the web view during development keeps its page).
 */
export function openStartupPage(page: StartupPage): void {
  const { hash } = window.location;
  if (hash !== '' && hash !== '#' && hash !== '#/') {
    return;
  }
  const path = startupPath(page);
  if (path !== '/') {
    window.history.replaceState(null, '', `#${path}`);
  }
}
