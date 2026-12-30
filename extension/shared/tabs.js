import { resolveWatchedTab, sameSaved, savedFrom, watchableTabs } from '../core/watched-tab.js';
import { currentSessionId, getSavedTab, setSavedTab } from './store.js';

/**
 * Looks for the chosen tab among the open ones, and keeps its stored id, address and
 * title current so that it can be found again later.
 *
 * @returns {{status: 'none'|'found'|'missing', tab: object|null, saved: object|null, open: object[]}}
 */
export async function findWatchedTab() {
  const [tabs, saved, sessionId] = await Promise.all([chrome.tabs.query({}), getSavedTab(), currentSessionId()]);
  const open = watchableTabs(tabs);
  const { status, tab } = resolveWatchedTab(saved, open, saved?.sessionId === sessionId);
  if (tab) {
    const current = savedFrom(tab, sessionId);
    if (!sameSaved(saved, current)) await setSavedTab(current);
  }
  return { status, tab, saved, open };
}

/** Remembers `tab` as the one to watch. */
export async function chooseWatchedTab(tab) {
  await setSavedTab(savedFrom(tab, await currentSessionId()));
}
