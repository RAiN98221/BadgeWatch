// Keeps the small badge on the toolbar button in step with what is being watched.
import { toolbarBadge } from '../core/status.js';
import { getAreas, getCheck, getSettings } from '../shared/store.js';

export async function refreshToolbar() {
  const [settings, areas, check] = await Promise.all([getSettings(), getAreas(), getCheck()]);
  const { text, color } = toolbarBadge({ settings, areas, check });
  await Promise.all([chrome.action.setBadgeText({ text }), chrome.action.setBadgeBackgroundColor({ color })]);
}
