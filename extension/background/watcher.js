// Reads the watched areas from the watched tab, and saves new markings.
import { boxProblem, clientRectToStream, paintedRect, rescaleBox } from '../core/geometry.js';
import { AREAS, areaName } from '../core/settings.js';
import { NO_CHECK, getAreas, getCheck, getSettings, setAreas, setCheck } from '../shared/store.js';
import { findWatchedTab } from '../shared/tabs.js';

const CONTENT_FILES = ['content/camera.js', 'content/marker.js'];

// Checks and markings run one at a time, so they never work from each other's half-saved state.
let queue = Promise.resolve();
function serial(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

/** Resolves once nothing is running or waiting. */
export const settled = () => queue;

/** Sends a message to the page scripts in a tab, putting them there first if needed. */
async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Nothing answered: a fresh page, or one loaded before the extension was.
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

async function capture(tabId, requests) {
  const reply = await sendToTab(tabId, { type: 'bw:capture', areas: requests });
  if (!reply?.areas) throw new Error('The watched tab did not answer.');
  return reply;
}

const sameSize = (a, b) => a.width === b.width && a.height === b.height;

/**
 * Captures the given areas. Boxes are stored for the resolution they were marked at, so
 * when the stream has a different resolution they are scaled to it first.
 */
async function look(tabId, ids, areas, previous) {
  const sizes = {};
  for (const id of ids) sizes[id] = previous.areas[id]?.size ?? areas[id].streamSize;
  const requests = () =>
    ids.map((id) => ({ id, source: areas[id].source, box: rescaleBox(areas[id].box, areas[id].streamSize, sizes[id]) }));

  let reply = await capture(tabId, requests());
  const resized = ids.filter((id) => reply.areas[id].size && !sameSize(reply.areas[id].size, sizes[id]));
  if (resized.length) {
    for (const id of resized) sizes[id] = reply.areas[id].size;
    reply = await capture(tabId, requests());
  }

  const now = Date.now();
  const result = { areas: {}, stream: null };
  for (const id of ids) {
    const shot = reply.areas[id];
    result.areas[id] = shot.image
      ? { live: shot.image, at: now, size: shot.size, resized: !sameSize(shot.size, areas[id].streamSize) }
      : { problem: shot.problem };
    if (!result.stream && shot.size) {
      const before = previous.stream;
      const counted = typeof shot.frames === 'number' && typeof before?.frames === 'number' && before.kind === shot.kind;
      result.stream = {
        kind: shot.kind,
        width: shot.size.width,
        height: shot.size.height,
        hidden: reply.hidden,
        frames: shot.frames,
        newFrames: counted && shot.frames >= before.frames ? shot.frames - before.frames : null,
      };
    }
  }
  return result;
}

async function check() {
  const result = { ...NO_CHECK, areas: {}, lastCheckAt: Date.now() };
  try {
    const [settings, areas, previous, found] = await Promise.all([getSettings(), getAreas(), getCheck(), findWatchedTab()]);
    const ids = AREAS.map((area) => area.id).filter((id) => areas[id] && settings.enabled[id]);
    if (!found.tab) result.tabProblem = found.status === 'none' ? 'none' : 'missing';
    else if (ids.length) Object.assign(result, await look(found.tab.id, ids, areas, previous));
  } catch {
    result.tabProblem = 'unreachable';
  }
  await setCheck(result);
}

/** Reads every marked, switched-on area once and stores the result. */
export const runCheck = () => serial(check);

/** Brings the watched tab to the front and starts the drag-a-box overlay on it. */
export async function startMarking(areaId) {
  if (!AREAS.some((area) => area.id === areaId)) return { ok: false, reason: 'unknown-area' };
  const { tab } = await findWatchedTab();
  if (!tab) return { ok: false, reason: 'no-tab' };
  try {
    const shown = await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(shown.windowId, { focused: true });
    await sendToTab(tab.id, { type: 'bw:mark', areaId, name: areaName(areaId) });
    return { ok: true };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}

/** Turns a box dragged on the watched tab into a saved area, with its idle look. */
export function saveMarked({ areaId, drag, element }, senderTabId) {
  return serial(async () => {
    if (!AREAS.some((area) => area.id === areaId)) return { ok: false, reason: 'unknown-area' };
    const { tab } = await findWatchedTab();
    if (!tab || tab.id !== senderTabId) return { ok: false, reason: 'wrong-tab' };

    const painted = paintedRect(element.content, element.intrinsic, element.fit, element.position);
    const box = clientRectToStream(drag, painted, element.intrinsic);
    if (!box) return { ok: false, reason: 'outside' };
    const problem = boxProblem(box);
    if (problem) return { ok: false, reason: problem };

    const source = { tag: element.tag, id: element.id };
    let shot;
    try {
      shot = (await capture(tab.id, [{ id: areaId, box, source }])).areas[areaId];
    } catch {
      return { ok: false, reason: 'unreachable' };
    }
    if (!shot.image) return { ok: false, reason: shot.problem };

    const areas = await getAreas();
    areas[areaId] = { box, streamSize: shot.size, source, idle: shot.image, markedAt: Date.now() };
    await setAreas(areas);
    await check();
    return { ok: true };
  });
}

/** Replaces an area's idle look with how it looks right now. */
export function recaptureIdle(areaId) {
  return serial(async () => {
    const [areas, previous, { tab }] = await Promise.all([getAreas(), getCheck(), findWatchedTab()]);
    if (!areas[areaId]) return { ok: false, reason: 'not-marked' };
    if (!tab) return { ok: false, reason: 'no-tab' };
    let shot;
    try {
      shot = (await look(tab.id, [areaId], areas, previous)).areas[areaId];
    } catch {
      return { ok: false, reason: 'unreachable' };
    }
    if (!shot.live) return { ok: false, reason: shot.problem };
    areas[areaId] = { ...areas[areaId], idle: shot.live };
    await setAreas(areas);
    await check();
    return { ok: true };
  });
}
