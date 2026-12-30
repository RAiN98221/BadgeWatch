// Decides when the next check runs.
//
// Chrome stops an idle background worker after about 30 seconds and will not fire an alarm
// sooner than 30 seconds ahead. So short waits use a timer, which keeps working because
// every check calls Chrome and so keeps the worker awake, and an alarm stands behind it
// to wake the worker again if Chrome stopped it anyway. Long waits use the alarm alone.
import { AREAS } from '../core/settings.js';
import { getAreas, getCheck, getSavedTab, getSettings, setNextCheckAt } from '../shared/store.js';
import { refreshToolbar } from './toolbar.js';
import { runCheck, settled } from './watcher.js';

const ALARM = 'check';
const SHORT_WAIT = 30_000;
const ALARM_GRACE = 2_000;

let timer = null;
let latestCall = 0;

async function intervalIfWatching() {
  const [settings, areas, savedTab] = await Promise.all([getSettings(), getAreas(), getSavedTab()]);
  const somethingToWatch = AREAS.some(({ id }) => areas[id] && settings.enabled[id]);
  return settings.watching && savedTab && somethingToWatch ? settings.intervalSeconds * 1000 : null;
}

async function due() {
  timer = null;
  await runCheck();
  await arm();
}

/** Sets the timer and the alarm for the next check, unless a newer call has taken over. */
async function schedule(call) {
  const interval = await intervalIfWatching();
  const { lastCheckAt } = await getCheck();
  if (call !== latestCall) return;

  if (interval === null) {
    await Promise.all([chrome.alarms.clear(ALARM), setNextCheckAt(null)]);
    return;
  }
  const nextAt = Math.max(Date.now(), (lastCheckAt ?? 0) + interval);
  const wait = nextAt - Date.now();
  if (wait < SHORT_WAIT) timer = setTimeout(due, wait);
  await Promise.all([
    chrome.alarms.create(ALARM, { when: wait < SHORT_WAIT ? nextAt + ALARM_GRACE : nextAt }),
    setNextCheckAt(nextAt),
  ]);
}

/**
 * Schedules the next check from the time of the last one, or cancels it when there is
 * nothing to watch. Safe to call at any time and any number of times. It runs after every
 * check and every change of the settings, so it also brings the toolbar button up to date.
 */
export async function arm() {
  const call = ++latestCall;
  clearTimeout(timer);
  timer = null;

  await settled();
  await Promise.all([schedule(call), refreshToolbar()]);
}

/** Runs a check right away, then carries on with the normal schedule. */
export async function checkNow() {
  await runCheck();
  await arm();
}

export function isCheckAlarm(alarm) {
  return alarm.name === ALARM;
}
