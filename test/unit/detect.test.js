import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MIN_FOLLOW_MATCH, MIN_ICON_MATCH, analyze, badgeThreshold, findBadge, findIcon, iconMatch, isBadgeRed, resize,
} from '../../extension/core/detect.js';
import { crop } from '../../tools/png.js';
import {
  BLUE, BOX, DOCK, PURPLE, RED, WHITE, blank, blurred, copy, disc, dockRow, iconBox, noisy, pill, rect, screen, withBadge, withPointer,
} from './pictures.js';

const NORMAL = badgeThreshold(5);
const look = (live, idle, threshold = NORMAL) => analyze(live, idle, threshold).observed;
const between = (value, low, high, what) => assert.ok(value >= low && value <= high, `${what}: ${value} should be within ${low}–${high}`);

test('badgeThreshold: higher sensitivity accepts smaller badges', () => {
  between(badgeThreshold(5), 0.0179, 0.0181, 'the default');
  between(badgeThreshold(10), 0.0059, 0.0061, 'the most sensitive');
  between(badgeThreshold(1), 0.043, 0.044, 'the least sensitive');
  for (let step = 1; step < 10; step += 1) assert.ok(badgeThreshold(step) > badgeThreshold(step + 1));
});

test('isBadgeRed accepts badge reds and nothing else', () => {
  for (const colour of [RED, [233, 60, 50], [246, 77, 62], [214, 48, 49], [255, 69, 58]]) {
    assert.equal(isBadgeRed(...colour), true, `rgb(${colour}) is a badge red`);
  }
  const others = {
    orange: [255, 149, 0], pink: [255, 150, 160], 'dark red': [120, 20, 20], magenta: [255, 0, 128], purple: PURPLE,
    blue: BLUE, white: WHITE, grey: [128, 128, 128], black: [0, 0, 0], 'dull brick': [170, 90, 80],
  };
  for (const [name, colour] of Object.entries(others)) assert.equal(isBadgeRed(...colour), false, `${name} is not a badge red`);
});

test('an icon that looks like its idle look is idle', () => {
  const idle = iconBox();
  const result = analyze(copy(idle), idle, NORMAL);
  assert.deepEqual(result, { observed: 'idle', iconMatch: 1, badgeArea: 0, badge: null });
});

test('a badge on the icon is detected, with its size', () => {
  const idle = iconBox();
  const live = withBadge(idle);
  const result = analyze(live, idle, NORMAL);
  assert.equal(result.observed, 'badge');
  between(result.badgeArea, 0.05, 0.07, 'badge area');
  between(result.iconMatch, 0.97, 1, 'icon match');
  const { box } = findBadge(live, idle);
  assert.deepEqual(result.badge, box, 'where the badge is, for reading its number');
  between(box.x, 50, 52, 'badge left');
  between(box.y, 6, 8, 'badge top');
  between(box.w, 21, 23, 'badge width');
  between(box.h, 21, 23, 'badge height');
});

test('a wide badge that holds several digits is detected', () => {
  const idle = iconBox();
  const live = copy(idle);
  pill(live, 36, 6, 40, 22, RED);
  for (const x of [44, 53, 62]) rect(live, x, 11, 5, 12, WHITE);
  assert.equal(look(live, idle), 'badge');
});

test('compression noise and a soft picture do not change the result', () => {
  const idle = iconBox();
  for (const seed of [1, 2, 3]) {
    assert.equal(look(noisy(idle, 14, seed), idle), 'idle', `noisy idle, seed ${seed}`);
    assert.equal(look(noisy(withBadge(idle), 14, seed), idle), 'badge', `noisy badge, seed ${seed}`);
  }
  assert.equal(look(blurred(idle), idle), 'idle');
  assert.equal(look(blurred(withBadge(idle)), idle), 'badge');
  assert.equal(look(blurred(noisy(withBadge(idle), 14)), noisy(idle, 14, 9)), 'badge');
});

test('the mouse pointer on the icon does not hide it or its badge', () => {
  const idle = iconBox();
  assert.equal(look(withPointer(idle), idle), 'idle');
  const result = analyze(withPointer(withBadge(idle)), idle, NORMAL);
  assert.equal(result.observed, 'badge');
  assert.ok(result.iconMatch >= MIN_ICON_MATCH);
});

test('what is behind the Dock may change freely', () => {
  const idle = iconBox();
  for (const backdrop of [WHITE, [20, 20, 20], BLUE, RED]) {
    assert.equal(look(iconBox({ backdrop }), idle), 'idle', `backdrop rgb(${backdrop}) without a badge`);
    assert.equal(look(withBadge(iconBox({ backdrop })), idle), 'badge', `backdrop rgb(${backdrop}) with a badge`);
  }
  // A red window that also shows beside the icon is one large shape, not a badge.
  const besides = iconBox({ backdrop: RED });
  rect(besides, 66, 0, 12, BOX, RED);
  assert.equal(look(besides, idle), 'idle');
});

test('red that is not a badge is ignored', () => {
  const idle = iconBox();
  const speckled = copy(idle);
  for (const [x, y] of [[50, 10], [60, 20], [70, 12], [56, 4], [66, 24]]) rect(speckled, x, y, 2, 2, RED);
  assert.equal(look(speckled, idle), 'idle', 'specks');

  const underlined = rect(copy(idle), 40, 12, 36, 4, RED);
  assert.equal(look(underlined, idle), 'idle', 'a thin line');

  const ring = disc(disc(copy(idle), 62, 18, 12, RED), 62, 18, 9, DOCK);
  assert.equal(look(ring, idle), 'idle', 'a hollow ring');

  const lowLeft = disc(copy(idle), 12, 66, 9, RED);
  assert.deepEqual(findBadge(lowLeft, idle), { area: 0, box: null }, 'a red dot away from the top right corner');
});

test('red that belongs to the icon itself is not a badge, and a real badge still is', () => {
  // An icon with its own red dot, like a record button.
  const idle = disc(iconBox({ tile: [30, 30, 30], mark: 'ring' }), 36, 24, 7, RED);
  assert.equal(look(copy(idle), idle), 'idle');
  assert.equal(look(noisy(idle, 10), idle), 'idle');
  assert.equal(look(withBadge(idle), idle), 'badge');
});

test('a plain surface in the colour of the icon is not the icon', () => {
  // With the Dock hidden, the box may show wallpaper close to the Teams purple.
  const idle = iconBox();
  for (const colour of [PURPLE, [106, 79, 163], [70, 110, 220]]) {
    const result = analyze(blank(BOX, BOX, colour), idle, NORMAL);
    assert.equal(result.observed, 'lost', `rgb(${colour})`);
    assert.ok(result.iconMatch <= 0.5);
    assert.equal(findIcon(blank(400, BOX + 8, colour), idle), null, `rgb(${colour}) in the Dock row`);
  }
  assert.equal(look(noisy(blank(BOX, BOX, PURPLE), 14), idle), 'lost');
});

test('sensitivity decides whether a very small badge counts', () => {
  const idle = iconBox();
  const live = rect(copy(idle), 66, 8, 7, 7, RED); // 0.8% of the box
  assert.equal(look(live, idle, badgeThreshold(5)), 'idle');
  assert.equal(look(live, idle, badgeThreshold(10)), 'badge');
  assert.equal(look(withBadge(idle), idle, badgeThreshold(1)), 'badge', 'a normal badge counts even at the lowest sensitivity');
});

test('another icon, a shifted icon or an empty Dock is "lost"', () => {
  const idle = iconBox();
  assert.equal(look(iconBox({ tile: BLUE, mark: 'ring' }), idle), 'lost', 'another icon');
  assert.equal(look(blank(BOX, BOX), idle), 'lost', 'the Dock without the icon');
  assert.equal(look(blank(BOX, BOX, [106, 79, 163]), idle), 'lost', 'the desktop, Dock hidden');

  const row = dockRow([iconBox({ tile: BLUE, mark: 'ring' }), idle]);
  const shifted = crop(row, 39, 4, BOX, BOX); // half an icon to the left
  assert.equal(look(shifted, idle), 'lost', 'the icon moved half its width');
  // A badge on a neighbour that slid into the box must not count either.
  const neighbour = analyze(withBadge(iconBox({ tile: BLUE, mark: 'ring' })), idle, NORMAL);
  assert.equal(neighbour.observed, 'lost');
  assert.equal(neighbour.badge, null);
});

test('a shift of a pixel or two is still the icon', () => {
  const idle = iconBox();
  const row = dockRow([idle], { lead: 4 });
  for (const dx of [-2, -1, 1, 2]) {
    const result = analyze(crop(row, 4 + dx, 4, BOX, BOX), idle, NORMAL);
    assert.equal(result.observed, 'idle', `shifted by ${dx}`);
  }
});

test('iconMatch leaves out the pixels under the badge', () => {
  const idle = iconBox();
  const live = rect(copy(idle), 30, 27, 32, 20, RED);
  const covered = { x: 30, y: 27, w: 32, h: 20 };
  assert.ok(iconMatch(live, idle) < 0.8);
  assert.equal(iconMatch(live, idle, covered), 1);
});

test('findIcon locates the icon in a Dock row', () => {
  const idle = iconBox();
  const others = [iconBox({ tile: BLUE, mark: 'ring' }), iconBox({ tile: [47, 179, 107], mark: 'ring' })];
  const row = dockRow([others[0], others[1], idle, others[0]], { gap: 6, lead: 11 });
  const expected = { x: 11 + 2 * (BOX + 6), y: 4 };

  assert.deepEqual(findIcon(row, idle), { ...expected, match: 1 });

  const rough = findIcon(blurred(noisy(row, 14)), idle);
  assert.equal(rough.x, expected.x);
  assert.equal(rough.y, expected.y);
  assert.ok(rough.match >= MIN_FOLLOW_MATCH);

  // With a badge and the pointer on it, it is still found.
  const busy = dockRow([others[0], others[1], withPointer(withBadge(idle)), others[0]], { gap: 6, lead: 11 });
  const found = findIcon(busy, idle);
  assert.equal(found.x, expected.x);
  assert.equal(found.y, expected.y);
});

test('findIcon reports nothing when the icon is not in the row', () => {
  const idle = iconBox();
  const others = [iconBox({ tile: BLUE, mark: 'ring' }), iconBox({ tile: [47, 179, 107], mark: 'ring' })];
  assert.equal(findIcon(dockRow([others[0], others[1], others[0]], { gap: 6 }), idle), null);
  assert.equal(findIcon(blank(400, BOX + 8, [106, 79, 163]), idle), null);
  assert.equal(findIcon(blank(BOX - 10, BOX + 8), idle), null, 'a row narrower than the icon');
  // The same shape in another colour is another app.
  assert.equal(findIcon(dockRow([iconBox({ tile: BLUE })]), idle), null);
});

test('resize scales a picture and keeps its colours', () => {
  const picture = iconBox();
  assert.equal(resize(picture, BOX, BOX), picture, 'the same size is returned as it is');

  const half = resize(picture, 39, 39);
  assert.equal(half.width, 39);
  assert.equal(half.height, 39);
  assert.equal(half.data.length, 39 * 39 * 4);
  assert.deepEqual([...half.data.subarray((30 * 39 + 5) * 4, (30 * 39 + 5) * 4 + 4)], [...PURPLE, 255]);

  const flat = resize(blank(10, 6, [10, 200, 30]), 33, 17);
  for (let at = 0; at < flat.data.length; at += 4) assert.deepEqual([...flat.data.subarray(at, at + 4)], [10, 200, 30, 255]);
});

test('an idle look taken at another resolution still matches', () => {
  const idle = iconBox();
  for (const size of [52, 117]) {
    const live = resize(idle, size, size); // what the stream shows after a resolution change
    assert.equal(look(live, resize(idle, size, size)), 'idle');
    const badge = resize(withBadge(idle), size, size);
    const result = analyze(badge, resize(idle, size, size), NORMAL);
    assert.equal(result.observed, 'badge', `badge at ${size} pixels`);
    between(result.badgeArea, 0.045, 0.07, 'badge area');
  }
});

// ---- crops cut from screenshots of the real remote Mac ----

test('real crops: an icon whose background changed is idle', () => {
  const result = analyze(screen('large-teams-live'), screen('large-teams-idle'), NORMAL);
  assert.equal(result.observed, 'idle');
  assert.equal(result.badgeArea, 0);
  between(result.iconMatch, 0.95, 1, 'icon match');
  assert.equal(look(screen('small-outlook-live'), screen('small-outlook-idle')), 'idle');
});

test('real crops: a real badge is detected', () => {
  const result = analyze(screen('large-outlook-live-badge'), screen('large-outlook-idle'), NORMAL);
  assert.equal(result.observed, 'badge');
  between(result.badgeArea, 0.06, 0.1, 'badge area');
  between(result.iconMatch, 0.95, 1, 'icon match');
});

test('real crops: a real badge with the mouse pointer on the icon is detected', () => {
  const result = analyze(screen('small-teams-live-badge-pointer'), screen('small-teams-idle'), NORMAL);
  assert.equal(result.observed, 'badge');
  between(result.badgeArea, 0.04, 0.08, 'badge area');
  assert.ok(result.iconMatch >= MIN_ICON_MATCH);
});

test('real crops: real badges count at every sensitivity', () => {
  for (const step of [1, 10]) {
    assert.equal(look(screen('large-outlook-live-badge'), screen('large-outlook-idle'), badgeThreshold(step)), 'badge');
    assert.equal(look(screen('small-teams-live-badge-pointer'), screen('small-teams-idle'), badgeThreshold(step)), 'badge');
    assert.equal(look(screen('large-teams-live'), screen('large-teams-idle'), badgeThreshold(step)), 'idle');
  }
});

test('real crops: the Outlook icon in the Teams box is "lost"', () => {
  const teams = screen('large-teams-idle');
  const outlook = resize(screen('large-outlook-idle'), teams.width, teams.height);
  assert.equal(look(outlook, teams), 'lost');
  const withBadgeOn = resize(screen('large-outlook-live-badge'), teams.width, teams.height);
  assert.equal(look(withBadgeOn, teams), 'lost');
});

test('real crops: an icon is found in the real Dock row, wherever the row starts', () => {
  const row = screen('dock-row');
  const outlook = crop(row, 238, 0, 46, 50);
  assert.deepEqual(findIcon(row, outlook), { x: 238, y: 0, match: 1 });
  assert.deepEqual(findIcon(crop(row, 37, 0, 400, 50), outlook), { x: 201, y: 0, match: 1 });
  assert.equal(findIcon(crop(row, 0, 0, 230, 50), outlook), null);

  // The Teams icon in the same row carries a badge and is still found from a look without one.
  const teams = crop(row, 112, 0, 50, 50);
  rect(teams, 34, 10, 16, 17, DOCK); // paint the badge over, as an idle look would not have it
  const found = findIcon(row, teams);
  assert.equal(found.x, 112);
  assert.equal(found.y, 0);
});
