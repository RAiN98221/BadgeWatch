// Which open tab is the one the user chose to watch. Pure functions, no Chrome calls.

const WEB_PAGE = /^https?:/i;
const MAX_TITLE = 60;

/** Tabs that can be watched: ordinary web pages only. */
export function watchableTabs(tabs) {
  return tabs.filter((tab) => Number.isInteger(tab.id) && tab.id >= 0 && WEB_PAGE.test(tab.url ?? ''));
}

/** A page's address without its query string and fragment, or '' if the URL is unusable. */
function pageAddress(url) {
  try {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname;
  } catch {
    return '';
  }
}

/** What gets stored for the chosen tab. */
export function savedFrom(tab, sessionId) {
  return { tabId: tab.id, url: tab.url, title: tab.title ?? '', sessionId };
}

export function sameSaved(a, b) {
  return Boolean(a && b) && a.tabId === b.tabId && a.url === b.url && a.title === b.title && a.sessionId === b.sessionId;
}

/**
 * Finds the saved tab among the open ones.
 *
 * Tab ids are only stable within one browser session, so outside it (after a Chrome
 * restart or an extension reload) an id counts only if the tab still shows the saved
 * page. Failing that, the tab is looked up by address.
 *
 * @returns {{status: 'none'|'found'|'missing', tab: object|null}}
 */
export function resolveWatchedTab(saved, tabs, sameSession) {
  if (!saved) return { status: 'none', tab: null };

  const address = pageAddress(saved.url);
  const showsSavedPage = (tab) => address !== '' && pageAddress(tab.url) === address;

  const byId = tabs.find((tab) => tab.id === saved.tabId);
  if (byId && (sameSession || showsSavedPage(byId))) return { status: 'found', tab: byId };

  const byAddress = tabs.find((tab) => tab.url === saved.url) ?? tabs.find(showsSavedPage);
  return byAddress ? { status: 'found', tab: byAddress } : { status: 'missing', tab: null };
}

/** Text for a tab in the picker: its title, plus the host when the title does not name it. */
export function tabLabel(tab) {
  let host = '';
  try {
    host = new URL(tab.url).host;
  } catch {
    // leave the host out
  }
  const title = (tab.title ?? '').trim();
  if (!title) return host || 'Untitled tab';
  const short = title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title;
  return host && !title.toLowerCase().includes(host.toLowerCase()) ? `${short} · ${host}` : short;
}
