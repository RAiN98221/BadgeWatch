// BadgeWatch background worker: the one place that reads the watched tab and decides what happens.
import { normalizeSettings } from '../core/settings.js';
import { arm, checkNow, isCheckAlarm } from './scheduler.js';
import { forgetTaughtDigits, recaptureIdle, saveMarked, startMarking, teachNumber } from './watcher.js';

const OWN_PAGES = chrome.runtime.getURL('');
const fromOwnPage = (sender) => Boolean(sender.url?.startsWith(OWN_PAGES));

/** For work that ends with a check of its own: brings the schedule in step with that check. */
async function thenArm(work) {
  const reply = await work;
  await arm();
  return reply;
}

// Requests from the popup and the detection window.
const PAGE_REQUESTS = {
  'check-now': async () => {
    await checkNow();
    return { ok: true };
  },
  mark: ({ areaId }) => startMarking(areaId),
  'recapture-idle': ({ areaId }) => recaptureIdle(areaId),
  'teach-number': ({ areaId, digits, live }) => thenArm(teachNumber(areaId, digits, live)),
  'forget-digits': () => thenArm(forgetTaughtDigits()),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  let reply;
  if (message?.type === 'marked' && sender.tab) reply = saveMarked(message, sender.tab.id);
  else if (Object.hasOwn(PAGE_REQUESTS, message?.type) && fromOwnPage(sender)) reply = PAGE_REQUESTS[message.type](message);
  else return false;

  reply.then(sendResponse, () => sendResponse({ ok: false, reason: 'failed' }));
  return true; // the answer comes later
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (isCheckAlarm(alarm)) arm();
});

/** The settings that change what a check concludes, as one comparable value. */
function detectionSettings(stored) {
  const { sensitivity, followDock } = normalizeSettings(stored);
  return `${sensitivity}/${followDock}`;
}

// The schedule depends on the settings, the marked areas and the chosen tab. A change to how
// badges are detected is applied at once, so that the cards show what it does.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const { settings } = changes;
  const detectionChanged = settings && detectionSettings(settings.oldValue) !== detectionSettings(settings.newValue);
  if (detectionChanged && normalizeSettings(settings.newValue).watching) checkNow();
  else if (settings || changes.areas || changes.watchedTab) arm();
});

// Runs every time Chrome starts the worker: after install, at browser start, and on any wake-up.
arm();
