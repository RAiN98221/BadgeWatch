// Looks at pixels: is the icon there, does it carry a badge, and where did it move to.
// Pure functions. An image is { width, height, data } with RGBA bytes, as ImageData has them.

/** The icon counts as present when its middle matches the idle look at least this well. */
export const MIN_ICON_MATCH = 0.6;
/** A place in the Dock row counts as the icon only with at least this match. */
export const MIN_FOLLOW_MATCH = 0.75;

// Two pixels agree when no colour channel differs by more than this. Video compression
// alone moves colours by a fraction of it.
const TOLERANCE = 48;

// The middle of the box, as fractions of its size. The user marks the icon with room for the
// badge at the top right, so the icon's own pixels are in the lower middle; the strip above
// shows whatever window is behind the Dock and is left out.
const CORE = { left: 0.2, right: 0.8, top: 0.35, bottom: 0.85 };

// An icon has a drawing worth judging on its own when it fills at least this share of the middle.
const MIN_DRAWING = 0.03;

// Shape limits for a badge: a filled circle, or a pill when it holds several digits.
const MIN_BADGE_SIDE = 5;
const MAX_BADGE_HEIGHT = 0.6; // of the box's shorter side
const MIN_BADGE_ASPECT = 0.7;
const MAX_BADGE_ASPECT = 2.8;
const MIN_BADGE_FILL = 0.4;
const MAX_IDLE_RED = 0.3; // of the badge area: red that is already part of the idle look
// macOS puts the badge on the icon's top right corner, so its centre is never in the left
// part of the box or near its bottom, however loosely the box was drawn.
const MIN_BADGE_CENTRE_X = 0.4;
const MAX_BADGE_CENTRE_Y = 0.6;

/**
 * The share of the box a badge must cover to count, for a sensitivity from 1 (least
 * sensitive) to 10. The default of 5 gives 1.8%; a typical badge covers 4% to 8%.
 */
export function badgeThreshold(sensitivity) {
  return 0.006 * 3 ** ((10 - sensitivity) / 5);
}

/** The bright, saturated red of a macOS badge, as measured on a real PiKVM stream. */
export function isBadgeRed(r, g, b) {
  if (r < 140 || r < g || r < b) return false;
  const spread = r - Math.min(g, b);
  if (spread < 0.6 * r) return false;
  const hue = (60 * (g - b)) / spread; // degrees away from pure red
  return hue >= -15 && hue <= 16;
}

function redMask(image) {
  const mask = new Uint8Array(image.width * image.height);
  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    const at = pixel * 4;
    if (isBadgeRed(image.data[at], image.data[at + 1], image.data[at + 2])) mask[pixel] = 1;
  }
  return mask;
}

/** Groups of touching red pixels, each with its pixel count and bounding box. */
function redBlobs(image) {
  const { width, height } = image;
  const mask = redMask(image);
  const blobs = [];
  const stack = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (mask[start] !== 1) continue;
    const blob = { pixels: 0, left: width, right: 0, top: height, bottom: 0 };
    mask[start] = 2;
    stack.push(start);
    while (stack.length) {
      const pixel = stack.pop();
      const x = pixel % width;
      const y = (pixel - x) / width;
      blob.pixels += 1;
      blob.left = Math.min(blob.left, x);
      blob.right = Math.max(blob.right, x);
      blob.top = Math.min(blob.top, y);
      blob.bottom = Math.max(blob.bottom, y);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] === 1) {
            mask[next] = 2;
            stack.push(next);
          }
        }
      }
    }
    blobs.push(blob);
  }
  return blobs;
}

/**
 * The badge in a crop, if there is one: the largest red blob that has a badge's shape, sits
 * where a badge would, and is not part of the idle look.
 *
 * @returns {{area: number, box: {x, y, w, h}|null}} area is the share of the crop it covers
 */
export function findBadge(live, idle) {
  const idleRed = redMask(idle);
  const shorter = Math.min(live.width, live.height);
  let best = null;
  for (const blob of redBlobs(live)) {
    const w = blob.right - blob.left + 1;
    const h = blob.bottom - blob.top + 1;
    if (w < MIN_BADGE_SIDE || h < MIN_BADGE_SIDE || h > MAX_BADGE_HEIGHT * shorter) continue;
    if (w / h < MIN_BADGE_ASPECT || w / h > MAX_BADGE_ASPECT) continue;
    if (blob.pixels / (w * h) < MIN_BADGE_FILL) continue;
    if (blob.left + w / 2 < MIN_BADGE_CENTRE_X * live.width || blob.top + h / 2 > MAX_BADGE_CENTRE_Y * live.height) continue;
    let already = 0;
    for (let y = blob.top; y <= blob.bottom; y += 1) {
      for (let x = blob.left; x <= blob.right; x += 1) already += idleRed[y * idle.width + x];
    }
    if (already > MAX_IDLE_RED * blob.pixels) continue;
    if (!best || blob.pixels > best.pixels) best = { pixels: blob.pixels, box: { x: blob.left, y: blob.top, w, h } };
  }
  return best ? { area: best.pixels / (live.width * live.height), box: best.box } : { area: 0, box: null };
}

function coreOf(width, height) {
  return {
    left: Math.round(width * CORE.left),
    right: Math.round(width * CORE.right),
    top: Math.round(height * CORE.top),
    bottom: Math.round(height * CORE.bottom),
  };
}

function agrees(a, at, b, bt) {
  return (
    Math.abs(a[at] - b[bt]) <= TOLERANCE && Math.abs(a[at + 1] - b[bt + 1]) <= TOLERANCE && Math.abs(a[at + 2] - b[bt + 2]) <= TOLERANCE
  );
}

/** The colour that most of the icon's middle has, such as the purple of the Teams tile. */
function mainColour(idle, core) {
  const bins = new Map();
  let fullest = null;
  for (let y = core.top; y < core.bottom; y += 1) {
    for (let x = core.left; x < core.right; x += 1) {
      const at = (y * idle.width + x) * 4;
      const key = ((idle.data[at] >> 4) << 8) | ((idle.data[at + 1] >> 4) << 4) | (idle.data[at + 2] >> 4);
      let bin = bins.get(key);
      if (!bin) bins.set(key, (bin = { count: 0, r: 0, g: 0, b: 0 }));
      bin.count += 1;
      bin.r += idle.data[at];
      bin.g += idle.data[at + 1];
      bin.b += idle.data[at + 2];
      if (!fullest || bin.count > fullest.count) fullest = bin;
    }
  }
  return fullest ? [fullest.r / fullest.count, fullest.g / fullest.count, fullest.b / fullest.count] : [0, 0, 0];
}

/**
 * Whether a pixel of the idle look is part of the icon's drawing and not of its main colour.
 * It has to differ by more than twice the tolerance, so that no single colour can agree with
 * both: a plain surface in the icon's main colour then never passes for the icon.
 */
function standsOut(data, at, main) {
  return (
    Math.abs(data[at] - main[0]) > 2 * TOLERANCE ||
    Math.abs(data[at + 1] - main[1]) > 2 * TOLERANCE ||
    Math.abs(data[at + 2] - main[2]) > 2 * TOLERANCE
  );
}

/**
 * The match from the pixels that agree: [plain agreeing, plain counted, drawing agreeing,
 * drawing counted]. The plain part and the drawing each count for half, however many
 * pixels they have; an icon with next to no drawing is judged on all its pixels alike.
 */
function share([plainSame, plain, drawnSame, drawn]) {
  const all = plain + drawn;
  if (!all) return 0;
  if (!plain || drawn < MIN_DRAWING * all) return (plainSame + drawnSame) / all;
  return (plainSame / plain + drawnSame / drawn) / 2;
}

/**
 * How much of the icon's middle looks like the idle look, from 0 to 1.
 *
 * @param live  the picture to judge
 * @param idle  the idle look; `live` is at least as large
 * @param skip  a box in idle pixels that is not counted either way: the badge
 * @param left  where the idle look's left edge is in `live`
 * @param top   where its top edge is
 */
export function iconMatch(live, idle, skip = null, left = 0, top = 0) {
  const core = coreOf(idle.width, idle.height);
  const main = mainColour(idle, core);
  const counts = [0, 0, 0, 0];
  for (let y = core.top; y < core.bottom; y += 1) {
    for (let x = core.left; x < core.right; x += 1) {
      if (skip && x >= skip.x - 2 && x < skip.x + skip.w + 2 && y >= skip.y - 2 && y < skip.y + skip.h + 2) continue;
      const at = (y * idle.width + x) * 4;
      const kind = standsOut(idle.data, at, main) ? 2 : 0;
      counts[kind + 1] += 1;
      if (agrees(idle.data, at, live.data, ((top + y) * live.width + left + x) * 4)) counts[kind] += 1;
    }
  }
  return share(counts);
}

/**
 * What one look at an area shows.
 *
 * @param live      the crop just read
 * @param idle      the idle look, at the same size as `live`
 * @param threshold the share of the crop a badge must cover, from badgeThreshold()
 * @returns {{observed: 'idle'|'badge'|'lost', iconMatch: number, badgeArea: number, badge: {x, y, w, h}|null}}
 *          badge is where the badge is in the crop, when one is observed
 */
export function analyze(live, idle, threshold) {
  const badge = findBadge(live, idle);
  const match = iconMatch(live, idle, badge.box);
  let observed = 'lost';
  if (match >= MIN_ICON_MATCH) observed = badge.area >= threshold ? 'badge' : 'idle';
  return { observed, iconMatch: match, badgeArea: badge.area, badge: observed === 'badge' ? badge.box : null };
}

/** How far the picture at a place in the row is from the idle look's middle: the summed colour difference. */
function difference(row, idle, core, left, top) {
  let sum = 0;
  for (let y = core.top; y < core.bottom; y += 1) {
    for (let x = core.left; x < core.right; x += 1) {
      const at = (y * idle.width + x) * 4;
      const rt = ((top + y) * row.width + left + x) * 4;
      sum += Math.abs(idle.data[at] - row.data[rt]) + Math.abs(idle.data[at + 1] - row.data[rt + 1]) + Math.abs(idle.data[at + 2] - row.data[rt + 2]);
    }
  }
  return sum;
}

/**
 * Finds where the icon is inside a picture of the Dock row, by sliding the idle look along
 * it. Every second pixel of the icon's middle is compared first, which is plenty to tell
 * places apart; the best place is then settled to the pixel with all of them.
 *
 * @returns {{x: number, y: number, match: number}|null} the box's top-left in `row` pixels
 */
export function findIcon(row, idle) {
  const core = coreOf(idle.width, idle.height);
  const main = mainColour(idle, core);
  const points = []; // x, y and kind (0 plain, 1 drawing) of each compared pixel
  const totals = [0, 0];
  for (let y = core.top; y < core.bottom; y += 2) {
    for (let x = core.left; x < core.right; x += 2) {
      const kind = standsOut(idle.data, (y * idle.width + x) * 4, main) ? 1 : 0;
      points.push(x, y, kind);
      totals[kind] += 1;
    }
  }
  // What one miss of each kind takes off the match, as share() weighs them.
  const all = totals[0] + totals[1];
  const balanced = totals[0] > 0 && totals[1] >= MIN_DRAWING * all;
  const cost = balanced ? [0.5 / totals[0], 0.5 / totals[1]] : [1 / all, 1 / all];

  let allowed = 1 - MIN_FOLLOW_MATCH; // how much a place may lose and still win
  let best = null;
  for (let top = 0; top + idle.height <= row.height; top += 1) {
    for (let left = 0; left + idle.width <= row.width; left += 1) {
      let lost = 0;
      for (let point = 0; point < points.length && lost <= allowed; point += 3) {
        const x = points[point];
        const y = points[point + 1];
        if (!agrees(idle.data, (y * idle.width + x) * 4, row.data, ((top + y) * row.width + left + x) * 4)) lost += cost[points[point + 2]];
      }
      if (lost > allowed) continue;
      best = { x: left, y: top };
      allowed = lost - 1e-9; // from here on only a strictly better place replaces it
      if (allowed < 0) break;
    }
    if (best && allowed < 0) break;
  }
  if (!best) return null;

  // Neighbouring places differ only along the icon's edges, which counting agreeing pixels
  // cannot tell apart on a soft picture; the total colour difference can.
  let settled = null;
  for (let top = Math.max(0, best.y - 2); top <= Math.min(row.height - idle.height, best.y + 2); top += 1) {
    for (let left = Math.max(0, best.x - 2); left <= Math.min(row.width - idle.width, best.x + 2); left += 1) {
      const off = difference(row, idle, core, left, top);
      if (!settled || off < settled.off) settled = { x: left, y: top, off };
    }
  }
  const match = iconMatch(row, idle, null, settled.x, settled.y);
  return match >= MIN_FOLLOW_MATCH ? { x: settled.x, y: settled.y, match } : null;
}

/** The image scaled to another size, blending neighbouring pixels. */
export function resize(image, width, height) {
  if (image.width === width && image.height === height) return image;
  const data = new Uint8ClampedArray(width * height * 4);
  const scaleX = image.width / width;
  const scaleY = image.height / height;
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(image.height - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(image.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(image.width - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(image.width - 1, x0 + 1);
      const fx = sx - x0;
      for (let channel = 0; channel < 4; channel += 1) {
        const top = image.data[(y0 * image.width + x0) * 4 + channel] * (1 - fx) + image.data[(y0 * image.width + x1) * 4 + channel] * fx;
        const bottom = image.data[(y1 * image.width + x0) * 4 + channel] * (1 - fx) + image.data[(y1 * image.width + x1) * 4 + channel] * fx;
        data[(y * width + x) * 4 + channel] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return { width, height, data };
}
