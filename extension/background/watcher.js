// Reads the watched areas from the watched tab, judges what they show, and saves new markings.
import { CONFIRM_DELAY_MS, sameLook, settle } from '../core/area-state.js';
import { analyze, badgeThreshold, findBadge, findIcon } from '../core/detect.js';
import { MAX_DIGITS, digitShapes, readNumber } from '../core/digits.js';
import { boxProblem, clientRectToStream, effectiveBox, paintedRect, searchRow } from '../core/geometry.js';
import { knownShapes, withTaught } from '../core/known-digits.js';
import { AREAS, areaName } from '../core/settings.js';
import { NO_CHECK, getAreas, getCheck, getSettings, getTaughtDigits, setAreas, setCheck, setTaughtDigits } from '../shared/store.js';
import { findWatchedTab } from '../shared/tabs.js';
import { decode, idleLook } from './pixels.js';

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sameSize = (a, b) => a.width === b.width && a.height === b.height;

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

/** Reads boxes from the stream. `requests` is a list of { id, box, source }. */
async function capture(tabId, requests) {
  const reply = await sendToTab(tabId, { type: 'bw:capture', areas: requests });
  if (!reply?.areas) throw new Error('The watched tab did not answer.');
  return reply;
}

/**
 * Reads the given areas at the place each one currently is. Boxes are stored for the
 * resolution they were marked at, so the stream's resolution has to be known first; it is
 * taken from the last check and corrected with a second reading if it turns out to differ.
 *
 * @returns {{reply, sizes}} the camera's answer, and the stream size each area was read at
 */
async function shoot(tabId, ids, areas, previous) {
  const sizes = {};
  for (const id of ids) sizes[id] = previous.areas[id]?.size ?? areas[id].streamSize;
  const requests = () => ids.map((id) => ({ id, source: areas[id].source, box: effectiveBox(areas[id], sizes[id]) }));

  let reply = await capture(tabId, requests());
  const resized = ids.filter((id) => reply.areas[id].size && !sameSize(reply.areas[id].size, sizes[id]));
  if (resized.length) {
    for (const id of resized) sizes[id] = reply.areas[id].size;
    reply = await capture(tabId, requests());
  }
  return { reply, sizes };
}

/** What one crop shows, with the badge's number if it has a badge, or null when the area could not be read. */
async function judge(shot, area, threshold, known) {
  if (!shot.image) return null;
  const live = await decode(shot.image);
  const idle = await idleLook(area.idle, live.width, live.height);
  const verdict = analyze(live, idle, threshold);
  const reading = verdict.badge ? readNumber(live, verdict.badge, known) : null;
  return { ...verdict, threshold, reading };
}

/**
 * Looks along the Dock row for icons that are no longer in their boxes.
 *
 * @returns the new place of each one that was found, as { id: { x, y, size } }
 */
async function follow(tabId, ids, areas, sizes) {
  const rows = {};
  for (const id of ids) rows[id] = searchRow(effectiveBox(areas[id], sizes[id]), sizes[id]);
  const reply = await capture(tabId, ids.map((id) => ({ id, source: areas[id].source, box: rows[id] })));
  const moved = {};
  for (const id of ids) {
    const shot = reply.areas[id];
    if (!shot.image || !sameSize(shot.size, sizes[id])) continue;
    const box = effectiveBox(areas[id], sizes[id]);
    const place = findIcon(await decode(shot.image), await idleLook(areas[id].idle, box.w, box.h));
    if (place) moved[id] = { x: rows[id].x + place.x, y: rows[id].y + place.y, size: sizes[id] };
  }
  return moved;
}

/**
 * One look at the given areas: reads them, judges each, and follows icons that have moved
 * along the Dock. A new place is saved, so that later looks start from there.
 *
 * @returns {{areas, entries, stream}} the areas as they are now saved, one entry per area
 *          ({ live, at, size, resized, seen, metrics, reading } or { problem }), and what is
 *          known about the stream
 */
async function look(tabId, ids, areas, previous, settings, known) {
  const threshold = badgeThreshold(settings.sensitivity);
  const { reply, sizes } = await shoot(tabId, ids, areas, previous);
  const verdicts = {};
  for (const id of ids) verdicts[id] = await judge(reply.areas[id], areas[id], threshold, known);

  const lost = ids.filter((id) => verdicts[id]?.observed === 'lost');
  if (settings.followDock && lost.length) {
    const moved = await follow(tabId, lost, areas, sizes);
    const found = Object.keys(moved);
    if (found.length) {
      areas = { ...areas };
      for (const id of found) areas[id] = { ...areas[id], moved: moved[id] };
      await setAreas(areas);
      const again = await shoot(tabId, found, areas, { areas: Object.fromEntries(found.map((id) => [id, { size: sizes[id] }])) });
      for (const id of found) {
        reply.areas[id] = again.reply.areas[id];
        verdicts[id] = await judge(reply.areas[id], areas[id], threshold, known);
      }
    }
  }

  const now = Date.now();
  const entries = {};
  let stream = null;
  for (const id of ids) {
    const shot = reply.areas[id];
    const verdict = verdicts[id];
    entries[id] = verdict
      ? {
          live: shot.image,
          at: now,
          size: shot.size,
          resized: !sameSize(shot.size, areas[id].streamSize),
          seen: { state: verdict.observed, number: verdict.reading?.number ?? null },
          metrics: { badgeArea: verdict.badgeArea, threshold: verdict.threshold, iconMatch: verdict.iconMatch },
          reading: verdict.reading && { text: verdict.reading.text, score: verdict.reading.score },
        }
      : { problem: shot.problem };
    if (!stream && shot.size) {
      const before = previous.stream;
      const counted = typeof shot.frames === 'number' && typeof before?.frames === 'number' && before.kind === shot.kind;
      stream = {
        kind: shot.kind,
        width: shot.size.width,
        height: shot.size.height,
        hidden: reply.hidden,
        frames: shot.frames,
        newFrames: counted && shot.frames >= before.frames ? shot.frames - before.frames : null,
      };
    }
  }
  return { areas, entries, stream };
}

/**
 * Reads the areas and settles each one's state and badge number. They change only when a
 * second look, a moment later, shows the same as the first.
 */
async function watch(tabId, ids, areas, previous, settings) {
  const known = knownShapes(await getTaughtDigits());
  const confirmed = (id) => {
    const before = previous.areas[id];
    return before?.state ? { state: before.state, number: before.number } : undefined;
  };
  let seen = await look(tabId, ids, areas, previous, settings, known);
  const first = Object.fromEntries(ids.map((id) => [id, seen.entries[id].seen]));

  if (ids.some((id) => first[id] && !sameLook(first[id], confirmed(id)))) {
    await sleep(CONFIRM_DELAY_MS);
    seen = await look(tabId, ids, seen.areas, { ...previous, areas: seen.entries }, settings, known);
  }

  const result = { areas: {}, stream: seen.stream };
  for (const id of ids) {
    const { seen: second, ...entry } = seen.entries[id];
    const settled = second && settle(confirmed(id), first[id], second);
    result.areas[id] = settled ? { ...entry, state: settled.state, number: settled.number } : entry;
  }
  return result;
}

async function check() {
  const result = { ...NO_CHECK, areas: {}, lastCheckAt: Date.now() };
  try {
    const [settings, areas, previous, found] = await Promise.all([getSettings(), getAreas(), getCheck(), findWatchedTab()]);
    const ids = AREAS.map((area) => area.id).filter((id) => areas[id] && settings.enabled[id]);
    if (!found.tab) result.tabProblem = found.status === 'none' ? 'none' : 'missing';
    else if (ids.length) Object.assign(result, await watch(found.tab.id, ids, areas, previous, settings));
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
      shot = (await shoot(tab.id, [areaId], areas, previous)).reply.areas[areaId];
    } catch {
      return { ok: false, reason: 'unreachable' };
    }
    if (!shot.image) return { ok: false, reason: shot.problem };
    areas[areaId] = { ...areas[areaId], idle: shot.image };
    await setAreas(areas);
    await check();
    return { ok: true };
  });
}

/**
 * Learns the digits of a badge from a live picture the user was shown, given the number
 * the user says it shows.
 *
 * @param digits the number as typed
 * @param live   that picture, as the card showed it
 */
export function teachNumber(areaId, digits, live) {
  return serial(async () => {
    if (typeof digits !== 'string' || !/^[0-9]+$/.test(digits) || digits.length > MAX_DIGITS) return { ok: false, reason: 'not-a-number' };
    const [areas, taught] = await Promise.all([getAreas(), getTaughtDigits()]);
    if (!areas[areaId]) return { ok: false, reason: 'not-marked' };
    if (typeof live !== 'string' || !live.startsWith('data:image/png;base64,')) return { ok: false, reason: 'no-badge' };

    const picture = await decode(live);
    const { box } = findBadge(picture, await idleLook(areas[areaId].idle, picture.width, picture.height));
    const shapes = box ? digitShapes(picture, box, knownShapes(taught), digits) : [];
    if (shapes.length !== digits.length) return { ok: false, reason: 'no-badge' };

    await setTaughtDigits(withTaught(taught, digits, shapes, Date.now()));
    await check();
    return { ok: true };
  });
}

/** Drops everything that was taught, and reads the badges again without it. */
export function forgetTaughtDigits() {
  return serial(async () => {
    await setTaughtDigits([]);
    await check();
    return { ok: true };
  });
}
