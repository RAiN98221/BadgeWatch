// BadgeWatch background worker: the one place that reads the watched tab and decides what happens.
import { arm, checkNow, isCheckAlarm } from './scheduler.js';
import { recaptureIdle, saveMarked, startMarking } from './watcher.js';

const OWN_PAGES = chrome.runtime.getURL('');
const fromOwnPage = (sender) => Boolean(sender.url?.startsWith(OWN_PAGES));

// Requests from the popup and the detection window.
const PAGE_REQUESTS = {
  'check-now': async () => {
    await checkNow();
    return { ok: true };
  },
  mark: ({ areaId }) => startMarking(areaId),
  'recapture-idle': ({ areaId }) => recaptureIdle(areaId),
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

// The schedule depends on the settings, the marked areas and the chosen tab.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.settings || changes.areas || changes.watchedTab)) arm();
});

// Runs every time Chrome starts the worker: after install, at browser start, and on any wake-up.
arm();
