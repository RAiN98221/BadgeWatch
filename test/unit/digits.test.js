import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBadge, resize } from '../../extension/core/detect.js';
import { GRID_H, GRID_W, MAX_DIGITS, digitShapes, likeness, packShape, readNumber, unpackShape } from '../../extension/core/digits.js';
import { MAX_TAUGHT_PER_DIGIT, knownShapes, withTaught } from '../../extension/core/known-digits.js';
import { crop, decodePng } from '../../tools/png.js';
import { RED, blurred, chromaHalved, copy, disc, iconBox, noisy, screen, softened } from './pictures.js';

// Sheets of badges drawn by tools/make-digits.js in fonts that the reader has no shapes of.
const SHEETS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'badges');
const INDEX = JSON.parse(fs.readFileSync(path.join(SHEETS_DIR, 'index.json'), 'utf8'));
const SHEETS = INDEX.sheets.map(({ file, font }) => ({ font, image: decodePng(fs.readFileSync(path.join(SHEETS_DIR, file))) }));
const BUILT_IN = knownShapes([]);

/** One badge from a sheet: the picture of its icon, and the same icon without a badge. */
function cell(sheet, row, column) {
  const { width, height } = INDEX.cell;
  return { live: crop(sheet.image, column * width, row * height, width, height), idle: crop(sheet.image, 0, row * height, width, height) };
}

/** Every badge on every sheet that shows a plain number, as { font, height, number, live, idle }. */
function badges() {
  const all = [];
  for (const sheet of SHEETS) {
    INDEX.heights.forEach((height, row) => {
      INDEX.numbers.forEach((number, column) => {
        if (/^[0-9]+$/.test(number)) all.push({ font: sheet.font, height, number, ...cell(sheet, row, column) });
      });
    });
  }
  return all;
}

function read(live, idle, known = BUILT_IN) {
  const { box } = findBadge(live, idle);
  assert.ok(box, 'the badge is found');
  return readNumber(live, box, known);
}

/** Reads every badge after `change` was applied to its picture, and sorts the results. */
function tally(change, known = BUILT_IN) {
  const result = { right: 0, unsure: [], wrong: [] };
  for (const badge of badges()) {
    const { number } = read(change(badge.live), badge.idle, known);
    const what = `${badge.number} in ${badge.font} on a ${badge.height} px badge`;
    if (number === Number(badge.number)) result.right += 1;
    else if (number === null) result.unsure.push(badge);
    else result.wrong.push(`${what} read as ${number}`);
  }
  return result;
}

const TOTAL = badges().length;
// The sheets as they are, read with the built-in shapes. Two tests start from this.
const CLEAN = tally((picture) => picture);
// What a video stream does to a picture: colour at half resolution, and a little noise.
const asVideo = (picture) => noisy(chromaHalved(picture), 8, 4);
const asSoftVideo = (picture) => noisy(chromaHalved(softened(picture)), 8, 5);

test('reads badge numbers in fonts it has never seen, from 18 px badges up', () => {
  assert.equal(TOTAL, 300);
  assert.deepEqual(CLEAN.wrong, []);
  assert.ok(CLEAN.right >= 0.95 * TOTAL, `${CLEAN.right} of ${TOTAL} read`);
});

test('reads them as a video stream shows them', () => {
  for (const [name, change] of Object.entries({ video: asVideo, 'soft video': asSoftVideo })) {
    const result = tally(change);
    assert.deepEqual(result.wrong, [], name);
    assert.ok(result.right >= 0.9 * TOTAL, `${name}: ${result.right} of ${TOTAL} read`);
  }
});

test('a badly blurred badge is mostly left unread, and hardly ever read wrong', () => {
  const result = tally(blurred);
  assert.ok(result.wrong.length <= 0.01 * TOTAL, `read wrong: ${result.wrong.join('; ')}`);
  assert.ok(result.right >= 0.7 * TOTAL, `${result.right} of ${TOTAL} read`);
});

test('digits that touch are told apart', () => {
  for (const sheet of SHEETS) {
    INDEX.heights.forEach((height, row) => {
      for (const number of ['11', '100', '1234']) {
        const { live, idle } = cell(sheet, row, INDEX.numbers.indexOf(number));
        assert.equal(read(live, idle).text.length, number.length, `${number} in ${sheet.font} on a ${height} px badge`);
      }
    });
  }
});

test('"99+" is shown as it is and is not a number', () => {
  const column = INDEX.numbers.indexOf('99+');
  for (const sheet of SHEETS) {
    INDEX.heights.forEach((height, row) => {
      const { live, idle } = cell(sheet, row, column);
      const where = `${sheet.font} on a ${height} px badge`;
      assert.deepEqual({ ...read(live, idle), score: 0 }, { number: null, text: '99+', score: 0 }, where);
      assert.equal(read(asVideo(live), idle).number, null, `${where}, as video`);
      assert.equal(read(blurred(live), idle).number, null, `${where}, blurred`);
    });
  }
});

test('a badge without a number reads as none', () => {
  const idle = iconBox();
  const dot = disc(copy(idle), 62, 18, 9, RED);
  assert.deepEqual(read(dot, idle), { number: null, text: '', score: 0 });
  assert.deepEqual(read(noisy(dot, 14), idle), { number: null, text: '', score: 0 });
});

test('real crops: the "1" on the real Outlook badge is read, at several sizes', () => {
  const live = screen('large-outlook-live-badge');
  const idle = screen('large-outlook-idle');
  const result = read(live, idle);
  assert.equal(result.number, 1);
  assert.ok(result.score > 0.7, `match ${result.score}`);
  for (const scale of [0.6, 0.8, 1.5]) {
    const size = [Math.round(live.width * scale), Math.round(live.height * scale)];
    assert.equal(read(resize(live, ...size), resize(idle, ...size)).number, 1, `at ${scale} times the size`);
  }
});

test('real crops: a badge too small to read is left unread, not guessed', () => {
  // A 15 pixel badge from a scaled-down screenshot; its digit is three pixels wide.
  const result = read(screen('small-teams-live-badge-pointer'), screen('small-teams-idle'));
  assert.ok(result.number === null || result.number === 1, `read as ${result.number}`);
  assert.equal(result.text.length, 1);
});

test('shapes survive being stored as text', () => {
  const { live, idle } = cell(SHEETS[0], 2, INDEX.numbers.indexOf('58'));
  const shapes = digitShapes(live, findBadge(live, idle).box, BUILT_IN);
  assert.equal(shapes.length, 2);
  for (const shape of shapes) {
    assert.equal(shape.length, GRID_W * GRID_H);
    const packed = packShape(shape);
    assert.match(packed, new RegExp(`^[0-9a-f]{${GRID_W * GRID_H}}$`));
    assert.ok(likeness(shape, unpackShape(packed)) > 0.93, 'sixteen grey levels lose next to nothing');
    assert.equal(packShape(unpackShape(packed)), packed);
  }
  for (const bad of ['', 'abc', 'z'.repeat(GRID_W * GRID_H), '0'.repeat(GRID_W * GRID_H + 1), null, undefined, 12]) {
    assert.equal(unpackShape(bad), null);
  }
});

test('a corrected number teaches the reader its digits', () => {
  assert.ok(CLEAN.unsure.length > 0, 'some badges in unseen fonts are not read at first');

  // One screen shows one font, so each font is taught and judged by itself.
  for (const { font } of SHEETS) {
    const unsure = CLEAN.unsure.filter((badge) => badge.font === font);
    let taught = [];
    for (const badge of unsure) {
      const { box } = findBadge(badge.live, badge.idle);
      const shapes = digitShapes(badge.live, box, knownShapes(taught), badge.number);
      assert.equal(shapes.length, badge.number.length, `one shape for each digit of ${badge.number}`);
      taught = withTaught(taught, badge.number, shapes, 1000);
    }
    const known = knownShapes(taught);
    for (const badge of unsure) {
      const what = `${badge.number} in ${font} on a ${badge.height} px badge`;
      assert.equal(read(badge.live, badge.idle, known).number, Number(badge.number), what);
      assert.equal(read(noisy(badge.live, 10, 6), badge.idle, known).number, Number(badge.number), `${what}, with noise`);
    }
    // Nothing is read wrong because of it. A digit that looks much like a taught one may
    // become unclear, until it is corrected too.
    for (const badge of badges().filter((one) => one.font === font)) {
      const { number } = read(badge.live, badge.idle, known);
      assert.ok(number === null || number === Number(badge.number), `${badge.number} in ${font} read as ${number} after teaching`);
    }
  }
});

test('teaching needs a badge that can hold the typed number', () => {
  const one = cell(SHEETS[0], 1, INDEX.numbers.indexOf('1'));
  const { box } = findBadge(one.live, one.idle);
  assert.equal(digitShapes(one.live, box, BUILT_IN, '1').length, 1);
  assert.deepEqual(digitShapes(one.live, box, BUILT_IN, '1234'), [], 'four digits do not fit a "1"');

  const wide = cell(SHEETS[0], 1, INDEX.numbers.indexOf('1234'));
  const wideBox = findBadge(wide.live, wide.idle).box;
  assert.equal(digitShapes(wide.live, wideBox, BUILT_IN, '1234').length, 4);
  assert.deepEqual(digitShapes(wide.live, wideBox, BUILT_IN, '7'), [], 'one digit cannot be that wide');

  const idle = iconBox();
  const dot = disc(copy(idle), 62, 18, 9, RED);
  assert.deepEqual(digitShapes(dot, findBadge(dot, idle).box, BUILT_IN, '5'), [], 'a badge without a number');
  assert.ok(MAX_DIGITS >= 4);
});

test('withTaught keeps a limited number of shapes for each digit', () => {
  const shapeOf = (number, row) => {
    const { live, idle } = cell(SHEETS[row % SHEETS.length], row % INDEX.heights.length, INDEX.numbers.indexOf(number));
    return digitShapes(live, findBadge(live, idle).box, BUILT_IN, number);
  };
  const four = shapeOf('4', 0);
  let taught = withTaught([], '4', four, 100);
  assert.deepEqual(taught, [{ digit: '4', shape: packShape(four[0]), at: 100 }]);

  // The same shape again only renews the one that is there.
  taught = withTaught(taught, '4', four, 200);
  assert.deepEqual(taught, [{ digit: '4', shape: packShape(four[0]), at: 200 }]);

  // Other digits are added next to it, each under the digit that was typed for it.
  taught = withTaught(taught, '58', shapeOf('58', 3), 300);
  assert.deepEqual(taught.map((entry) => entry.digit), ['4', '5', '8']);

  // Past the limit, the oldest shapes of that digit go and other digits stay.
  let many = taught;
  for (let extra = 0; extra < MAX_TAUGHT_PER_DIGIT + 3; extra += 1) {
    const shape = new Uint8Array(GRID_W * GRID_H);
    shape.fill(255, extra * 8, extra * 8 + 8); // unlike any other
    many = withTaught(many, '4', [shape], 1000 + extra);
  }
  const fours = many.filter((entry) => entry.digit === '4');
  assert.equal(fours.length, MAX_TAUGHT_PER_DIGIT);
  assert.equal(Math.min(...fours.map((entry) => entry.at)), 1003);
  assert.deepEqual(many.filter((entry) => entry.digit !== '4'), taught.filter((entry) => entry.digit !== '4'));
});

test('knownShapes adds the taught shapes to the built-in ones and skips damaged entries', () => {
  for (const digit of '0123456789+') assert.ok(BUILT_IN.some((entry) => entry.digit === digit), `built-in shapes for "${digit}"`);
  const good = { digit: '7', shape: packShape(BUILT_IN.find((entry) => entry.digit === '7').shape), at: 1 };
  const known = knownShapes([good, { digit: '7', shape: 'not a shape', at: 2 }, { digit: '3', at: 3 }]);
  assert.equal(known.length, BUILT_IN.length + 1);
  assert.equal(known.at(-1).digit, '7');
});
