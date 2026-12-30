// Everything BadgeWatch keeps in chrome.storage, in one place.
//
// Saved across restarts (local):
//   watchedTab   the chosen tab                      written by pages and the worker (same value)
//   settings     switches, check interval, detection written by pages only
//   areas        the marked boxes, their idle looks  written by the background worker only
//                and where each icon was last found
//   taughtDigits the digit shapes the user taught    written by the background worker only
// Lost on restart or extension reload (session):
//   sessionId    marks the lifetime of tab ids
//   check        the result of the last check        written by the background worker only
//   nextCheckAt  when the next check is due          written by the background worker only
import { normalizeSettings } from '../core/settings.js';

export const NO_CHECK = { lastCheckAt: null, tabProblem: null, stream: null, areas: {} };

async function read(area, key, fallback) {
  const stored = await chrome.storage[area].get(key);
  return stored[key] ?? fallback;
}

export const getSavedTab = () => read('local', 'watchedTab', null);
export const setSavedTab = (watchedTab) => chrome.storage.local.set({ watchedTab });

export const getSettings = async () => normalizeSettings(await read('local', 'settings', null));

/** Changes some settings. `enabled` is merged per area. */
export async function patchSettings(patch) {
  const current = await getSettings();
  const settings = normalizeSettings({ ...current, ...patch, enabled: { ...current.enabled, ...patch.enabled } });
  await chrome.storage.local.set({ settings });
  return settings;
}

export const getAreas = () => read('local', 'areas', {});
export const setAreas = (areas) => chrome.storage.local.set({ areas });

export const getTaughtDigits = () => read('local', 'taughtDigits', []);
export const setTaughtDigits = (taughtDigits) => chrome.storage.local.set({ taughtDigits });

export const getCheck = () => read('session', 'check', NO_CHECK);
export const setCheck = (check) => chrome.storage.session.set({ check });

export const getNextCheckAt = () => read('session', 'nextCheckAt', null);
export const setNextCheckAt = (nextCheckAt) => chrome.storage.session.set({ nextCheckAt });

/** An id that lasts as long as tab ids do: until Chrome restarts or the extension reloads. */
export async function currentSessionId() {
  const existing = await read('session', 'sessionId', null);
  if (existing) return existing;
  const sessionId = crypto.randomUUID();
  await chrome.storage.session.set({ sessionId });
  return sessionId;
}
