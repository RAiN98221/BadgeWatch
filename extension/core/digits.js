// Reads the number on a badge. Pure functions.
//
// A picture is { width, height, data } with RGBA bytes. The white of the digits is taken out
// of the red badge, cut into single digits, and each digit is compared with known shapes: the
// built-in ones, drawn in several fonts, and the ones the user has taught. A known shape is
// { digit, shape }, where digit is one character: 0 to 9, or a sign such as "+".
//
// A shape is a small grey picture of one digit, GRID_W by GRID_H cells, as a Uint8Array from
// 0 (badge red) to 255 (white). The digit fills the height and sits in the middle, as wide as
// it really is, so that a "1" stays narrow.
import { isBadgeRed } from './detect.js';

export const GRID_W = 14;
export const GRID_H = 14;
const CELLS = GRID_W * GRID_H;

// A digit counts as read when its best shape is at least this alike...
const MIN_DIGIT_SCORE = 0.55;
// ...and no other digit comes closer to it than this.
const MIN_DIGIT_LEAD = 0.04;

// The digits must be brighter than the red by at least this much, out of 255. Thin strokes
// on a soft picture are far from white.
const MIN_CONTRAST = 40;
// Digits keep clear of the badge's edge by more than this share of its height. Brightness
// that close to the edge comes from what is next to the badge, not from a digit.
const EDGE = 0.1;
// Fainter than this share of full white is taken as red.
const MIN_INK = 0.25;
// A row or column belongs to the digits when it holds at least this much white, in pixels.
const MIN_LINE = 0.6;
// How wide one digit can be, as a share of the digits' height. A "1" is the narrowest.
const MIN_DIGIT_WIDTH = 0.15;
const MAX_DIGIT_WIDTH = 1;
// Every digit but the "1" is at least this wide.
const MIN_ROUND_DIGIT_WIDTH = 0.3;
// Cutting a stretch of white once more has to make its pieces this much more digit-like,
// as a share of what one digit as wide as it is tall could score.
const CUT_COST = 0.05;
/** A badge shows a few digits at most; more white than this is not a number. */
export const MAX_DIGITS = 6;

/**
 * The white inside the badge, as a picture the size of the badge's box with 0 for red and
 * 1 for full white. Only pixels well inside the red on all four sides count, so that a
 * light window behind the badge's round corners is left out.
 */
function inkOf(image, box) {
  const { w, h } = box;
  const level = new Float32Array(w * h); // brightness, which video compression keeps sharper than colour
  const left = new Int32Array(h).fill(w);
  const right = new Int32Array(h).fill(-1);
  const top = new Int32Array(w).fill(h);
  const bottom = new Int32Array(w).fill(-1);
  const reds = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const at = ((box.y + y) * image.width + box.x + x) * 4;
      const r = image.data[at];
      const g = image.data[at + 1];
      const b = image.data[at + 2];
      level[y * w + x] = 0.299 * r + 0.587 * g + 0.114 * b;
      if (!isBadgeRed(r, g, b)) continue;
      reds.push(level[y * w + x]);
      if (x < left[y]) left[y] = x;
      if (x > right[y]) right[y] = x;
      if (y < top[x]) top[x] = y;
      if (y > bottom[x]) bottom[x] = y;
    }
  }
  const ink = new Float32Array(w * h);
  if (!reds.length) return ink;
  reds.sort((a, b) => a - b);
  const red = reds[reds.length >> 1];

  const edge = Math.max(1, Math.round(EDGE * h));
  const inside = (x, y) => x >= left[y] + edge && x <= right[y] - edge && y >= top[x] + edge && y <= bottom[x] - edge;
  let white = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) if (inside(x, y) && level[y * w + x] > white) white = level[y * w + x];
  }
  if (white - red < MIN_CONTRAST) return ink;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!inside(x, y)) continue;
      const share = (level[y * w + x] - red) / (white - red);
      if (share >= MIN_INK) ink[y * w + x] = Math.min(1, share);
    }
  }
  return ink;
}

/** The first and last index at which `sums` reaches a line's worth of white, or null. */
function extent(sums) {
  let first = -1;
  let last = -1;
  for (let index = 0; index < sums.length; index += 1) {
    if (sums[index] < MIN_LINE) continue;
    if (first < 0) first = index;
    last = index;
  }
  return first < 0 ? null : { first, last };
}

/** One point of the white picture, blended from the four pixels around it. */
function sample(ink, w, x, y, x0, x1, y0, y1) {
  const cx = Math.min(x1, Math.max(x0, x - 0.5));
  const cy = Math.min(y1, Math.max(y0, y - 0.5));
  const xa = Math.floor(cx);
  const ya = Math.floor(cy);
  const xb = Math.min(x1, xa + 1);
  const yb = Math.min(y1, ya + 1);
  const fx = cx - xa;
  const fy = cy - ya;
  const upper = ink[ya * w + xa] * (1 - fx) + ink[ya * w + xb] * fx;
  const lower = ink[yb * w + xa] * (1 - fx) + ink[yb * w + xb] * fx;
  return upper * (1 - fy) + lower * fy;
}

/**
 * The shape of the white between columns x0 and x1 and rows y0 and y1 (all inclusive): scaled
 * so that its height fills the grid, and placed in the middle. Anything too wide for the
 * grid is squeezed to fit. Each cell is averaged from three points across and three down.
 */
function shapeOf(ink, w, x0, x1, y0, y1) {
  const shape = new Uint8Array(CELLS);
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const used = Math.min(GRID_W, (width * GRID_H) / height); // grid columns the digit covers
  const start = (GRID_W - used) / 2;
  for (let gy = 0; gy < GRID_H; gy += 1) {
    for (let gx = 0; gx < GRID_W; gx += 1) {
      let sum = 0;
      for (let sy = 0; sy < 3; sy += 1) {
        for (let sx = 0; sx < 3; sx += 1) {
          const column = gx + (sx + 0.5) / 3;
          if (column < start || column > start + used) continue;
          const x = x0 + ((column - start) / used) * width;
          const y = y0 + ((gy + (sy + 0.5) / 3) / GRID_H) * height;
          sum += sample(ink, w, x, y, x0, x1, y0, y1);
        }
      }
      shape[gy * GRID_W + gx] = Math.round((sum / 9) * 255);
    }
  }
  return shape;
}

/** How alike two shapes are, from 0 to 1, with the second moved sideways by `dx` cells. */
function overlap(a, b, dx) {
  let shared = 0;
  let either = 0;
  for (let y = 0; y < GRID_H; y += 1) {
    for (let x = 0; x < GRID_W; x += 1) {
      const from = a[y * GRID_W + x];
      const bx = x - dx;
      const to = bx < 0 || bx >= GRID_W ? 0 : b[y * GRID_W + bx];
      shared += from < to ? from : to;
      either += from < to ? to : from;
    }
  }
  return either ? shared / either : 0;
}

/**
 * How alike two shapes are, from 0 to 1. The second is also tried one cell to the left and
 * to the right, as a digit's edges are never found to the exact pixel; all digits share
 * their top and bottom, so up and down need no such play.
 */
export function likeness(a, b) {
  return Math.max(overlap(a, b, -1), overlap(a, b, 0), overlap(a, b, 1));
}

/**
 * The digit a shape looks most like.
 *
 * @param known  the shapes to compare with, as [{ digit, shape }]
 * @returns {{digit: string|null, score: number, lead: number}} lead is how far ahead of the
 *          next best other digit it is
 */
function bestDigit(shape, known) {
  const scores = new Map();
  for (const { digit, shape: other } of known) {
    const score = likeness(shape, other);
    if (score > (scores.get(digit) ?? 0)) scores.set(digit, score);
  }
  let best = { digit: null, score: 0 };
  let next = 0;
  for (const [digit, score] of scores) {
    if (score > best.score) {
      next = best.score;
      best = { digit, score };
    } else if (score > next) next = score;
  }
  return { ...best, lead: best.score - next };
}

/** How much white each column of a shape holds. */
function columnsOf(shape) {
  const columns = new Float64Array(GRID_W);
  for (let cell = 0; cell < CELLS; cell += 1) columns[cell % GRID_W] += shape[cell];
  return columns;
}

// The known shapes with their columns, worked out once for a list.
const withColumns = new WeakMap();
function columnsOfAll(known) {
  let list = withColumns.get(known);
  if (!list) {
    list = known.map(({ shape }) => ({ shape, columns: columnsOf(shape) }));
    withColumns.set(known, list);
  }
  return list;
}

/**
 * How well a piece of white matches its best known shape, for deciding where to cut. This
 * is asked for every possible piece, so it has to be quick: no sideways play, and a known
 * shape is compared cell by cell only if its columns allow a better match than the best so
 * far. Two shapes cannot be more alike than their columns' amounts of white are.
 */
function bestScore(shape, known) {
  const columns = columnsOf(shape);
  let best = 0;
  for (const entry of columnsOfAll(known)) {
    let shared = 0;
    let either = 0;
    for (let x = 0; x < GRID_W; x += 1) {
      const mine = columns[x];
      const other = entry.columns[x];
      shared += mine < other ? mine : other;
      either += mine < other ? other : mine;
    }
    if (shared <= best * either) continue;
    const score = overlap(shape, entry.shape, 0);
    if (score > best) best = score;
  }
  return best;
}

/**
 * Cuts a stretch of white that has no gaps into digits. Digits that touch cannot be told
 * apart by their outline, so every way of cutting is tried and the one whose pieces look
 * most like digits wins.
 *
 * @returns the pieces as [{ x0, x1 }], left to right
 */
function cut(ink, w, from, to, y0, y1, known) {
  const height = y1 - y0 + 1;
  const narrowest = Math.max(1, Math.round(MIN_DIGIT_WIDTH * height));
  const widest = Math.max(narrowest, Math.round(MAX_DIGIT_WIDTH * height));
  const tooNarrowForTwo = to - from + 1 <= widest && to - from + 1 < 2 * narrowest + 1;
  if (tooNarrowForTwo || !known.length) return [{ x0: from, x1: to }];

  // Large digits are cut on a coarser raster, which is as exact as the comparison is anyway.
  const step = Math.max(1, Math.round(height / 10));
  const stops = [];
  for (let x = from; x <= to; x += step) stops.push(x);
  stops.push(to + 1);

  // best[i]: the best way to cut everything left of stops[i]
  const best = stops.map(() => null);
  best[0] = { total: 0, pieces: [] };
  for (let end = 1; end < stops.length; end += 1) {
    for (let start = end - 1; start >= 0; start -= 1) {
      const width = stops[end] - stops[start];
      if (width > widest) break;
      if (width < narrowest || !best[start]) continue;
      const score = bestScore(shapeOf(ink, w, stops[start], stops[end] - 1, y0, y1), known);
      const total = best[start].total + score * width - CUT_COST * height;
      if (!best[end] || total > best[end].total) {
        best[end] = { total, pieces: [...best[start].pieces, { x0: stops[start], x1: stops[end] - 1 }] };
      }
    }
  }
  return best[stops.length - 1]?.pieces ?? [{ x0: from, x1: to }];
}

/**
 * Cuts all the white into exactly the given characters, for learning from a badge whose
 * number the user has typed. The cuts are put where the pieces look most like those
 * characters.
 *
 * @returns the pieces as [{ x0, x1 }], or null if the white cannot hold that many
 */
function cutInto(ink, w, from, to, y0, y1, known, expected) {
  const height = y1 - y0 + 1;
  const narrowest = Math.max(1, Math.round(MIN_DIGIT_WIDTH * height));
  const widest = Math.max(narrowest, Math.round(MAX_DIGIT_WIDTH * height));
  const step = Math.max(1, Math.round(height / 10));
  const stops = [];
  for (let x = from; x <= to; x += step) stops.push(x);
  stops.push(to + 1);

  // best[i]: the best way to cut everything left of stops[i] into the characters so far
  let best = stops.map((stop, index) => (index === 0 ? { total: 0, pieces: [] } : null));
  for (const character of expected) {
    const shapes = known.filter((entry) => entry.digit === character);
    const least = character === '1' ? narrowest : Math.max(narrowest, Math.round(MIN_ROUND_DIGIT_WIDTH * height));
    const next = stops.map(() => null);
    for (let end = 1; end < stops.length; end += 1) {
      for (let start = end - 1; start >= 0; start -= 1) {
        const width = stops[end] - stops[start];
        if (width > widest) break;
        if (width < least || !best[start]) continue;
        const shape = shapeOf(ink, w, stops[start], stops[end] - 1, y0, y1);
        const score = Math.max(0, ...shapes.map((entry) => likeness(shape, entry.shape)));
        const total = best[start].total + score * width;
        if (!next[end] || total > next[end].total) {
          next[end] = { total, pieces: [...best[start].pieces, { x0: stops[start], x1: stops[end] - 1 }] };
        }
      }
    }
    best = next;
  }
  return best[stops.length - 1]?.pieces ?? null;
}

/** Trims empty columns off both ends of a piece. */
function trimmed(piece, ink, w, y0, y1) {
  const filled = (x) => {
    let sum = 0;
    for (let y = y0; y <= y1; y += 1) sum += ink[y * w + x];
    return sum >= MIN_LINE;
  };
  let { x0, x1 } = piece;
  while (x0 < x1 && !filled(x0)) x0 += 1;
  while (x1 > x0 && !filled(x1)) x1 -= 1;
  return { x0, x1 };
}

/**
 * The digits on a badge, left to right, each as a shape. Empty when the badge shows no
 * number, or more white than a number would have.
 *
 * @param image    the crop that shows the badge
 * @param box      where the badge is in it, as findBadge() reports it
 * @param known    the shapes that decide where touching digits are cut apart
 * @param expected the characters the badge is known to show, if it is; the result then has
 *                 one shape for each, or is empty if the badge cannot hold them
 */
export function digitShapes(image, box, known, expected = null) {
  const { w, h } = box;
  const ink = inkOf(image, box);
  const rowSums = new Float32Array(h);
  const columnSums = new Float32Array(w);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) rowSums[y] += ink[y * w + x];
  }
  const rows = extent(rowSums);
  if (!rows) return [];
  for (let y = rows.first; y <= rows.last; y += 1) {
    for (let x = 0; x < w; x += 1) columnSums[x] += ink[y * w + x];
  }

  let pieces = [];
  if (expected) {
    const columns = extent(columnSums);
    pieces = cutInto(ink, w, columns.first, columns.last, rows.first, rows.last, known, expected) ?? [];
  } else {
    for (let x = 0; x < w; x += 1) {
      if (columnSums[x] < MIN_LINE) continue;
      let end = x;
      while (end + 1 < w && columnSums[end + 1] >= MIN_LINE) end += 1;
      pieces.push(...cut(ink, w, x, end, rows.first, rows.last, known));
      x = end;
    }
    if (pieces.length > MAX_DIGITS) return [];
  }
  return pieces.map((piece) => {
    const { x0, x1 } = trimmed(piece, ink, w, rows.first, rows.last);
    return shapeOf(ink, w, x0, x1, rows.first, rows.last);
  });
}

/**
 * Reads the number on a badge.
 *
 * @returns {{number: number|null, text: string, score: number}} `text` is what the badge
 *          shows, with a "?" for each character that could not be read with confidence, and
 *          empty for a badge without a number; `number` is that as a number, or null when
 *          it is not all clear digits; `score` is how alike the least clear character was
 *          to a known shape, 0 to 1
 */
export function readNumber(image, box, known) {
  const read = digitShapes(image, box, known).map((shape) => bestDigit(shape, known));
  if (!read.length) return { number: null, text: '', score: 0 };
  const clear = (one) => one.digit !== null && one.score >= MIN_DIGIT_SCORE && one.lead >= MIN_DIGIT_LEAD;
  const text = read.map((one) => (clear(one) ? one.digit : '?')).join('');
  return {
    number: /^[0-9]+$/.test(text) ? Number(text) : null,
    text,
    score: Math.min(...read.map((one) => one.score)),
  };
}

const HEX = '0123456789abcdef';

/** A shape as text, one character per cell, for storing. Sixteen grey levels are plenty. */
export function packShape(shape) {
  let text = '';
  for (const cell of shape) text += HEX[cell >> 4];
  return text;
}

/** The shape stored by packShape(), or null if the text is not one. */
export function unpackShape(text) {
  if (typeof text !== 'string' || text.length !== CELLS) return null;
  const shape = new Uint8Array(CELLS);
  for (let cell = 0; cell < CELLS; cell += 1) {
    const level = HEX.indexOf(text[cell]);
    if (level < 0) return null;
    shape[cell] = level * 17;
  }
  return shape;
}
