import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_BOX, MIN_BOX, boxProblem, clientRectToStream, effectiveBox, paintedRect, rescaleBox, searchRow,
} from '../../extension/core/geometry.js';

const HD = { width: 1920, height: 1080 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} should be about ${expected}`);
function closeRect(actual, expected) {
  for (const key of ['x', 'y', 'width', 'height']) close(actual[key], expected[key]);
}

test('paintedRect: contain leaves bars above and below, or left and right', () => {
  closeRect(paintedRect({ x: 0, y: 100, width: 960, height: 700 }, HD, 'contain'), { x: 0, y: 180, width: 960, height: 540 });
  closeRect(paintedRect({ x: 50, y: 0, width: 1200, height: 540 }, HD, 'contain'), { x: 170, y: 0, width: 960, height: 540 });
});

test('paintedRect: fill stretches to the whole content box', () => {
  closeRect(paintedRect({ x: 5, y: 6, width: 1000, height: 1000 }, HD, 'fill'), { x: 5, y: 6, width: 1000, height: 1000 });
  closeRect(paintedRect({ x: 5, y: 6, width: 1000, height: 1000 }, HD), { x: 5, y: 6, width: 1000, height: 1000 });
});

test('paintedRect: cover overflows the content box', () => {
  closeRect(paintedRect({ x: 0, y: 0, width: 960, height: 1080 }, HD, 'cover'), { x: -480, y: 0, width: 1920, height: 1080 });
});

test('paintedRect: none keeps the picture at its own size', () => {
  closeRect(paintedRect({ x: 0, y: 0, width: 2000, height: 1200 }, HD, 'none'), { x: 40, y: 60, width: 1920, height: 1080 });
});

test('paintedRect: scale-down never enlarges', () => {
  closeRect(paintedRect({ x: 0, y: 0, width: 3840, height: 2160 }, HD, 'scale-down'), { x: 960, y: 540, width: 1920, height: 1080 });
  closeRect(paintedRect({ x: 0, y: 0, width: 960, height: 700 }, HD, 'scale-down'), { x: 0, y: 80, width: 960, height: 540 });
});

test('paintedRect: object-position moves the picture inside the free space', () => {
  const content = { x: 0, y: 100, width: 960, height: 700 };
  closeRect(paintedRect(content, HD, 'contain', '0% 0%'), { x: 0, y: 100, width: 960, height: 540 });
  closeRect(paintedRect(content, HD, 'contain', '50% 100%'), { x: 0, y: 260, width: 960, height: 540 });
  closeRect(paintedRect(content, HD, 'contain', '0px 20px'), { x: 0, y: 120, width: 960, height: 540 });
  closeRect(paintedRect(content, HD, 'contain', 'nonsense'), { x: 0, y: 180, width: 960, height: 540 });
});

test('clientRectToStream: scales a page rectangle to stream pixels', () => {
  const painted = { x: 10, y: 20, width: 960, height: 540 };
  assert.deepEqual(clientRectToStream({ x: 110, y: 120, width: 50, height: 40 }, painted, HD), { x: 200, y: 200, w: 100, h: 80 });
});

test('clientRectToStream: grows outward to whole pixels', () => {
  const painted = { x: 0, y: 0, width: 960, height: 540 };
  assert.deepEqual(clientRectToStream({ x: 10.3, y: 10.3, width: 10.3, height: 10.3 }, painted, HD), { x: 20, y: 20, w: 22, h: 22 });
});

test('clientRectToStream: clips to the stream, and misses give null', () => {
  const painted = { x: 100, y: 100, width: 960, height: 540 };
  assert.deepEqual(clientRectToStream({ x: 50, y: 50, width: 100, height: 100 }, painted, HD), { x: 0, y: 0, w: 100, h: 100 });
  assert.deepEqual(clientRectToStream({ x: 1000, y: 600, width: 500, height: 500 }, painted, HD), { x: 1800, y: 1000, w: 120, h: 80 });
  assert.equal(clientRectToStream({ x: 0, y: 0, width: 90, height: 90 }, painted, HD), null);
  assert.equal(clientRectToStream({ x: 1100, y: 300, width: 50, height: 50 }, painted, HD), null);
});

test('clientRectToStream: a stretched picture uses its own scale on each axis', () => {
  const painted = { x: 0, y: 0, width: 960, height: 1080 };
  assert.deepEqual(clientRectToStream({ x: 100, y: 100, width: 10, height: 10 }, painted, HD), { x: 200, y: 100, w: 20, h: 10 });
});

test('rescaleBox: follows a change of resolution', () => {
  const box = { x: 900, y: 960, w: 90, h: 96 };
  assert.deepEqual(rescaleBox(box, HD, { width: 1280, height: 720 }), { x: 600, y: 640, w: 60, h: 64 });
  assert.deepEqual(rescaleBox(box, HD, { width: 3840, height: 2160 }), { x: 1800, y: 1920, w: 180, h: 192 });
  assert.equal(rescaleBox(box, HD, { ...HD }), box);
});

test('rescaleBox: stays inside the stream', () => {
  const scaled = rescaleBox({ x: 1900, y: 1070, w: 20, h: 10 }, HD, { width: 100, height: 50 });
  assert.ok(scaled.x + scaled.w <= 100 && scaled.y + scaled.h <= 50);
  assert.ok(scaled.w >= 1 && scaled.h >= 1);
});

test('boxProblem', () => {
  assert.equal(boxProblem({ x: 0, y: 0, w: 80, h: 80 }), null);
  assert.equal(boxProblem({ x: 0, y: 0, w: MIN_BOX, h: MAX_BOX }), null);
  assert.equal(boxProblem({ x: 0, y: 0, w: MIN_BOX - 1, h: 80 }), 'too-small');
  assert.equal(boxProblem({ x: 0, y: 0, w: 80, h: MIN_BOX - 1 }), 'too-small');
  assert.equal(boxProblem({ x: 0, y: 0, w: MAX_BOX + 1, h: 80 }), 'too-large');
  assert.equal(boxProblem({ x: 0, y: 0, w: 80, h: MAX_BOX + 1 }), 'too-large');
});

const SMALL = { width: 1280, height: 720 };

test('effectiveBox: the marked box, scaled to the current resolution', () => {
  const area = { box: { x: 900, y: 990, w: 78, h: 78 }, streamSize: HD };
  assert.deepEqual(effectiveBox(area, HD), area.box);
  assert.deepEqual(effectiveBox(area, SMALL), { x: 600, y: 660, w: 52, h: 52 });
});

test('effectiveBox: follows the icon to where it was last found', () => {
  const area = { box: { x: 900, y: 990, w: 78, h: 78 }, streamSize: HD, moved: { x: 939, y: 991, size: HD } };
  assert.deepEqual(effectiveBox(area, HD), { x: 939, y: 991, w: 78, h: 78 });
  // Found at one resolution, read at another: the place is scaled like the box.
  assert.deepEqual(effectiveBox(area, SMALL), { x: 626, y: 661, w: 52, h: 52 });
  const foundSmall = { ...area, moved: { x: 626, y: 661, size: SMALL } };
  assert.deepEqual(effectiveBox(foundSmall, SMALL), { x: 626, y: 661, w: 52, h: 52 });
  assert.deepEqual(effectiveBox(foundSmall, HD), { x: 939, y: 992, w: 78, h: 78 });
  // A place that no longer fits on the screen is pulled back onto it.
  const edge = { ...area, moved: { x: 1900, y: 1070, size: HD } };
  assert.deepEqual(effectiveBox(edge, HD), { x: 1842, y: 1002, w: 78, h: 78 });
});

test('searchRow: a strip along the Dock around the box, kept on the screen', () => {
  assert.deepEqual(searchRow({ x: 900, y: 990, w: 78, h: 78 }, HD), { x: 432, y: 986, w: 1014, h: 86 });
  assert.deepEqual(searchRow({ x: 100, y: 1000, w: 78, h: 78 }, HD), { x: 0, y: 996, w: 646, h: 84 });
  assert.deepEqual(searchRow({ x: 1800, y: 2, w: 78, h: 78 }, HD), { x: 1332, y: 0, w: 588, h: 84 });
});
