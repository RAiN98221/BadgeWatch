// What the pages and the toolbar button show about an area and about the checks. Pure functions.
import { AREAS } from './settings.js';

const TAB_PROBLEMS = {
  none: { label: 'No tab chosen', detail: 'Pick the tab to watch first.' },
  missing: { label: 'Tab not found', detail: 'The watched tab is not open. Pick it again.' },
  unreachable: { label: "Can't read tab", detail: 'BadgeWatch cannot read the watched tab. Reload that tab and check again.' },
};

const STATES = {
  idle: { key: 'idle', label: 'Idle' },
  badge: { key: 'hit', label: 'Badge detected' },
  lost: {
    key: 'lost',
    label: 'Icon not found',
    detail: 'The icon is not where it was marked. If the Dock is hidden it will be found again when it is back; if the icon itself changed, re-mark it.',
  },
};

const AREA_PROBLEMS = {
  'no-stream': { label: 'Screen not found', detail: 'The remote screen picture was not found on the watched tab.' },
  'not-ready': { label: 'Screen not ready', detail: 'The remote screen has no picture yet.' },
  blocked: { label: 'Screen blocked', detail: 'The page does not allow its remote screen picture to be read.' },
};

/**
 * The status chip for one area.
 *
 * @param area     the stored marking for the area, or undefined if it is not marked
 * @param enabled  the area's own on/off switch
 * @param watching the main Watching switch
 * @param check    the result of the last check
 * @param latest   this area's entry in that result
 * @returns {{key: 'none'|'idle'|'hit'|'lost', label: string, detail?: string}}
 */
export function areaStatus({ area, enabled, watching, check, latest }) {
  if (!area) return { key: 'none', label: 'Not marked' };
  if (!watching) return { key: 'none', label: 'Paused' };
  if (!enabled) return { key: 'none', label: 'Off' };
  const tabProblem = TAB_PROBLEMS[check?.tabProblem];
  if (tabProblem) return { key: 'lost', ...tabProblem };
  const areaProblem = AREA_PROBLEMS[latest?.problem];
  if (areaProblem) return { key: 'lost', ...areaProblem };
  return STATES[latest?.state] ?? { key: 'none', label: 'Waiting' };
}

const TOOLBAR = {
  off: { text: '', color: '#667085' },
  hit: { text: '!', color: '#d92d20' },
  attention: { text: '?', color: '#b54708' },
  on: { text: 'ON', color: '#067647' },
};

/**
 * The small badge on the toolbar button: "!" when a badge is detected, "?" when a watched
 * area cannot be read or its icon is not found, "ON" when all is well, and nothing when
 * nothing is being watched. Only areas that are marked and switched on count.
 *
 * @param model { settings, areas, check }
 */
export function toolbarBadge({ settings, areas, check }) {
  if (!settings.watching) return TOOLBAR.off;
  const keys = AREAS.filter(({ id }) => areas[id] && settings.enabled[id]).map(
    ({ id }) => areaStatus({ area: areas[id], enabled: true, watching: true, check, latest: check.areas[id] }).key,
  );
  if (keys.includes('hit')) return TOOLBAR.hit;
  if (keys.includes('lost')) return TOOLBAR.attention;
  return keys.length ? TOOLBAR.on : TOOLBAR.off;
}

const percent = (share, digits) => `${(share * 100).toFixed(digits)}%`;

/**
 * What a badge shows, in words: the confirmed number, with how well its least clear digit
 * matched a known shape; otherwise what was made out of it.
 *
 * @param number  the confirmed number, or null
 * @param reading { text, score } from the latest look, or null
 */
export function badgeNumberText(number, reading) {
  if (number !== null && number !== undefined) {
    return reading?.text === String(number) ? `${number} (${percent(reading.score, 0)} match)` : String(number);
  }
  if (!reading?.text) return 'none';
  return reading.text.includes('?') ? `${reading.text} (unclear)` : reading.text;
}

/**
 * The numbers behind an area's status, as shown on its card.
 *
 * @param latest the area's entry in the last check: { state, metrics, number, reading }
 */
export function metricRows({ state, metrics, number, reading }) {
  const rows = [
    ['Red badge area', state === 'lost' ? '–' : percent(metrics.badgeArea, 1)],
    ['Alerts at', percent(metrics.threshold, 1)],
    ['Icon match', percent(metrics.iconMatch, 0)],
  ];
  if (state === 'badge') rows.push(['Badge number', badgeNumberText(number, reading)]);
  return rows;
}

const two = (number) => String(number).padStart(2, '0');

/** Local time of day as HH:MM:SS. */
export function clock(time) {
  const date = new Date(time);
  return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

/** The line under the area cards: when the last check ran and when the next one is due. */
export function checkInfoText({ watching, lastCheckAt, nextCheckAt }, now) {
  const last = lastCheckAt ? `Last check ${clock(lastCheckAt)}` : 'No check yet';
  if (!watching) return lastCheckAt ? `Watching is paused · ${last.toLowerCase()}` : 'Watching is paused';
  if (!nextCheckAt) return last;
  const seconds = Math.max(0, Math.ceil((nextCheckAt - now) / 1000));
  return `${last} · next in ${seconds} s`;
}

const KINDS = { video: 'video', canvas: 'canvas', img: 'image' };

/** A one-line description of the stream the crops were read from, for the detection window. */
export function streamInfoText(stream) {
  if (!stream) return '';
  const parts = [`Screen: ${KINDS[stream.kind] ?? stream.kind} ${stream.width}×${stream.height}`];
  parts.push(stream.hidden ? 'tab hidden' : 'tab visible');
  if (stream.newFrames === 0) parts.push('no new frames since the last check');
  else if (stream.newFrames > 0) parts.push(`${stream.newFrames} new frames since the last check`);
  return parts.join(' · ');
}
