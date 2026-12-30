// What the popup and the detection window share: reading the stored state, asking the
// background worker to do things, and saving a crop as a file.
import { checkInfoText } from '../core/status.js';
import { getAreas, getCheck, getNextCheckAt, getSettings, getTaughtDigits } from '../shared/store.js';

export async function loadModel() {
  const [settings, areas, check, nextCheckAt, taught] = await Promise.all([
    getSettings(), getAreas(), getCheck(), getNextCheckAt(), getTaughtDigits(),
  ]);
  return { settings, areas, check, nextCheckAt, taughtCount: taught.length };
}

/** Asks the background worker to do something, and returns its answer. */
export function request(type, details = {}) {
  return chrome.runtime.sendMessage({ type, ...details });
}

/** The "last check, next in" line for a model, as of now. */
export function checkInfo(model) {
  return checkInfoText(
    { watching: model.settings.watching, lastCheckAt: model.check.lastCheckAt, nextCheckAt: model.nextCheckAt },
    Date.now(),
  );
}

/**
 * Calls `refresh` now and again whenever stored state changes. Calls that arrive while one
 * is still running are folded into a single follow-up call.
 */
export function keepFresh(refresh) {
  let running = false;
  let again = false;
  async function run() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        await refresh();
      } while (again);
    } finally {
      running = false;
    }
  }
  chrome.storage.onChanged.addListener(run);
  return run();
}

const two = (number) => String(number).padStart(2, '0');

/** Downloads a crop as badgewatch-<area>-<date>-<time>.png. Does nothing without a crop. */
export function saveScreenshot(areaId, image) {
  if (!image) return;
  const now = new Date();
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const link = Object.assign(document.createElement('a'), { href: image, download: `badgewatch-${areaId}-${date}-${time}.png` });
  link.click();
}
