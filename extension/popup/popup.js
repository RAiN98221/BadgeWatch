import { resolveWatchedTab, sameSaved, savedFrom, tabLabel, watchableTabs } from '../core/watched-tab.js';

const SAVED_KEY = 'watchedTab';
const SESSION_KEY = 'sessionId';

const tabSelect = document.querySelector('#tabSelect');
const showTabButton = document.querySelector('#showTab');
const tabHint = document.querySelector('#tabHint');

let openTabs = [];
let sessionId = '';

/** An id that lasts as long as tab ids do: until Chrome restarts or the extension reloads. */
async function currentSessionId() {
  const stored = await chrome.storage.session.get(SESSION_KEY);
  if (stored[SESSION_KEY]) return stored[SESSION_KEY];
  const fresh = crypto.randomUUID();
  await chrome.storage.session.set({ [SESSION_KEY]: fresh });
  return fresh;
}

function chosenTab() {
  return openTabs.find((tab) => String(tab.id) === tabSelect.value) ?? null;
}

function draw(chosen, hint) {
  const placeholder = new Option(openTabs.length ? 'Choose a tab…' : 'No web pages are open', '');
  placeholder.disabled = true;
  placeholder.hidden = true;
  tabSelect.replaceChildren(placeholder, ...openTabs.map((tab) => new Option(tabLabel(tab), String(tab.id))));
  tabSelect.value = chosen ? String(chosen.id) : '';
  tabSelect.disabled = openTabs.length === 0;
  showTabButton.disabled = !chosen;
  tabHint.textContent = hint?.text ?? '';
  tabHint.classList.toggle('warn', Boolean(hint?.warn));
  tabHint.hidden = !hint;
}

async function refresh() {
  const [tabs, stored] = await Promise.all([chrome.tabs.query({}), chrome.storage.local.get(SAVED_KEY)]);
  openTabs = watchableTabs(tabs);
  const saved = stored[SAVED_KEY] ?? null;
  const { status, tab } = resolveWatchedTab(saved, openTabs, saved?.sessionId === sessionId);

  if (tab) {
    // Keep the stored id, address and title current, so the tab can be found again later.
    const current = savedFrom(tab, sessionId);
    if (!sameSaved(saved, current)) await chrome.storage.local.set({ [SAVED_KEY]: current });
  }

  let hint = null;
  if (status === 'none') hint = { text: 'Pick the tab that shows your PiKVM remote screen.' };
  if (status === 'missing') {
    const name = saved.title ? `"${saved.title}"` : 'The tab you chose';
    hint = { text: `${name} is no longer open. Pick the tab again.`, warn: true };
  }
  draw(tab, hint);
}

tabSelect.addEventListener('change', async () => {
  const tab = chosenTab();
  if (!tab) return;
  await chrome.storage.local.set({ [SAVED_KEY]: savedFrom(tab, sessionId) });
  await refresh();
});

showTabButton.addEventListener('click', async () => {
  const tab = chosenTab();
  if (!tab) return;
  try {
    const shown = await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(shown.windowId, { focused: true });
  } catch {
    // The tab was closed while the popup was open; show the current state instead.
    await refresh();
  }
});

sessionId = await currentSessionId();
await refresh();
