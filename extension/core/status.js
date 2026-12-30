// What the pages show about an area and about the checks. Pure functions.

const TAB_PROBLEMS = {
  none: { label: 'No tab chosen', detail: 'Pick the tab to watch first.' },
  missing: { label: 'Tab not found', detail: 'The watched tab is not open. Pick it again.' },
  unreachable: { label: "Can't read tab", detail: 'BadgeWatch cannot read the watched tab. Reload that tab and check again.' },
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
 * @returns {{key: 'none'|'idle'|'lost', label: string, detail?: string}}
 */
export function areaStatus({ area, enabled, watching, check, latest }) {
  if (!area) return { key: 'none', label: 'Not marked' };
  if (!watching) return { key: 'none', label: 'Paused' };
  if (!enabled) return { key: 'none', label: 'Off' };
  const tabProblem = TAB_PROBLEMS[check?.tabProblem];
  if (tabProblem) return { key: 'lost', ...tabProblem };
  const areaProblem = AREA_PROBLEMS[latest?.problem];
  if (areaProblem) return { key: 'lost', ...areaProblem };
  if (latest?.live) return { key: 'idle', label: 'Live' };
  return { key: 'none', label: 'Waiting' };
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
