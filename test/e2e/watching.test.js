import assert from 'node:assert/strict';
import {
  COLORS, assertColor, assertShowsIcon, badgeSpot, boxAround, cards, checkNow, drag, iconTile, markArea, openDemo,
  overlayShown, pictureReady, pixel, press, setBadge, setControl, startMarking, streamShowsIcon, toPage, toolbarShows,
} from './demo.js';
import { scenario, sleep, stored, until } from './harness.js';

const HD = { width: 1920, height: 1080 };
const SMALL = { width: 1280, height: 720 };

/** A saved box may be a pixel or two larger than what was dragged, never smaller. */
function assertBox(actual, wanted, message) {
  const edges = (box) => [box.x, box.y, box.x + box.w, box.y + box.h];
  const [left, top, right, bottom] = edges(actual);
  const [wantLeft, wantTop, wantRight, wantBottom] = edges(wanted);
  const fits = wantLeft - left >= 0 && wantLeft - left <= 2 && wantTop - top >= 0 && wantTop - top <= 2
    && right - wantRight >= 0 && right - wantRight <= 2 && bottom - wantBottom >= 0 && bottom - wantBottom <= 2;
  assert.ok(fits, `${message}: saved ${JSON.stringify(actual)}, dragged ${JSON.stringify(wanted)}`);
}

// Each stream kind, at a window shape that leaves bars on different sides of the picture.
const KINDS = [
  { mode: 'video', tag: 'VIDEO', viewport: { width: 1280, height: 800 } },
  { mode: 'canvas', tag: 'CANVAS', viewport: { width: 1500, height: 600 } },
  { mode: 'img', tag: 'IMG', viewport: { width: 1000, height: 900 } },
];

for (const { mode, tag, viewport } of KINDS) {
  scenario(`marks both icons on a ${mode} stream and shows them live`, async (chrome) => {
    const { demo, popup } = await openDemo(chrome, { mode, viewport });

    let state = await cards(popup);
    assert.equal(state.teams.chip, 'Not marked');
    assert.equal(state.teams.empty, 'No area marked yet. Mark the Teams icon on the watched tab.');
    assert.deepEqual(state.teams.buttons, { 'Mark area': true });

    for (const areaId of ['teams', 'outlook']) {
      const { tile, box, saved, state: now } = await markArea(demo, popup, areaId);
      assertBox(saved.box, box, `${areaId} box`);
      assert.deepEqual(saved.streamSize, HD);
      assert.deepEqual(saved.source, { tag, id: `stream-${mode === 'img' ? 'image' : mode}` });
      await assertShowsIcon(popup, saved.idle, areaId, tile, saved.box, `${areaId} idle look`);
      await assertShowsIcon(popup, now.check.areas[areaId].live, areaId, tile, saved.box, `${areaId} live crop`);
      assert.equal(now.check.areas[areaId].resized, false);
    }

    state = await until(() => cards(popup), (now) => now.outlook.chip === 'Idle', { what: 'both cards live' });
    for (const areaId of ['teams', 'outlook']) {
      assert.equal(state[areaId].chip, 'Idle');
      assert.equal(state[areaId].chipKind, 'idle');
      assert.ok(state[areaId].live.startsWith('data:image/png'));
      assert.ok(state[areaId].idle.startsWith('data:image/png'));
      assert.deepEqual(state[areaId].buttons, { 'Re-mark area': true, 'Re-capture idle look': true, 'Save screenshot': true });
      assert.deepEqual(state[areaId].hints, []);
    }
    assert.match((await stored(popup)).check.stream.kind, new RegExp(tag, 'i'));
    assert.equal(await overlayShown(demo), true, 'the "saved" note is still showing');
    await until(() => overlayShown(demo), (shown) => !shown, { what: 'the overlay to go away' });
  });
}

scenario('the crop stays on the icon when the window is resized, zoomed or full screen', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { tile, saved } = await markArea(demo, popup, 'teams');

  const shapes = [
    { width: 700, height: 900 },
    { width: 1920, height: 700 },
    { width: 1280, height: 800, deviceScaleFactor: 2 },
  ];
  for (const shape of shapes) {
    await demo.setViewport(shape);
    const state = await checkNow(popup);
    assert.deepEqual(state.areas.teams.box, saved.box, 'the stored box does not move');
    await assertShowsIcon(popup, state.check.areas.teams.live, 'teams', tile, saved.box, `at ${JSON.stringify(shape)}`);
  }

  await demo.bringToFront();
  await demo.click('#fullscreen');
  await until(() => demo.evaluate(() => Boolean(document.fullscreenElement)), Boolean, { what: 'full screen' });
  const state = await checkNow(popup);
  await assertShowsIcon(popup, state.check.areas.teams.live, 'teams', tile, saved.box, 'in full screen');
});

scenario('checks repeat on the chosen interval, also while the watched tab is hidden', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { tile, saved } = await markArea(demo, popup, 'teams');
  await press(popup, '[data-view="settings"]');
  assert.equal(await popup.$eval('#interval', (input) => input.value), '10');
  await setControl(popup, '#interval', '2');
  assert.equal((await stored(popup)).settings.intervalSeconds, 2);

  // Hide the demo tab behind another one.
  const other = await chrome.open(chrome.testPageUrl('notes'));
  await other.bringToFront();
  await until(() => demo.evaluate(() => document.visibilityState), (visibility) => visibility === 'hidden', { what: 'the demo tab to be hidden' });

  const times = [];
  let last = (await stored(popup)).check.lastCheckAt;
  for (let round = 0; round < 3; round += 1) {
    // The check is saved first and the one after it is scheduled a moment later.
    const state = await until(
      () => stored(popup),
      (now) => now.check.lastCheckAt > last && now.nextCheckAt > now.check.lastCheckAt,
      { what: 'the next scheduled check, with the one after it scheduled' },
    );
    times.push(state.check.lastCheckAt - last);
    last = state.check.lastCheckAt;
    assert.equal(state.check.stream.hidden, true, 'the check was made on a hidden tab');
  }
  for (const gap of times.slice(1)) assert.ok(gap >= 1900 && gap <= 3500, `checks are about 2 s apart, got ${gap} ms`);

  // A badge that appears while the tab is hidden shows up in the next crop.
  const spot = badgeSpot(tile, saved.box);
  let state = await stored(popup);
  assertColor(await pixel(popup, state.check.areas.teams.live, spot.x, spot.y), COLORS.teams, 'no badge yet, so the spot shows the tile');
  await demo.evaluate(() => window.demo.set({ teams: 3 }));
  state = await until(
    async () => {
      const now = await stored(popup);
      return { now, colour: await pixel(popup, now.check.areas.teams.live, spot.x, spot.y) };
    },
    ({ colour }) => colour[0] > 220 && colour[1] < 100,
    { what: 'the badge to show in the live crop of the hidden tab' },
  );
  assertColor(state.colour, COLORS.badge, 'badge colour');
  assert.ok(state.now.check.stream.newFrames > 0, 'new video frames arrived while hidden');
  assert.notEqual(state.now.check.areas.teams.live, saved.idle);
  assert.equal(state.now.areas.teams.idle, saved.idle, 'the idle look is untouched');
  assert.equal(state.now.check.areas.teams.state, 'badge', 'and it is detected on the hidden tab');
});

scenario('the Watching switch and the area switches stop the reading', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await markArea(demo, popup, 'outlook');
  await press(popup, '[data-view="settings"]');
  await setControl(popup, '#interval', '2');

  await setControl(popup, '#watching', false);
  let state = await until(() => stored(popup), (now) => now.nextCheckAt === null, { what: 'the schedule to be cancelled' });
  const frozen = state.check.lastCheckAt;
  await sleep(3000);
  state = await stored(popup);
  assert.equal(state.check.lastCheckAt, frozen, 'no check runs while paused');
  const paused = (await cards(popup)).teams;
  assert.equal(paused.chip, 'Paused');
  assert.deepEqual(paused.metrics, {}, 'no numbers are shown for an area that is not being watched');
  assert.match(await popup.$eval('#checkInfo', (info) => info.textContent), /^Watching is paused/);
  await toolbarShows(popup, '');

  await setControl(popup, '#watching', true);
  state = await until(() => stored(popup), (now) => now.check.lastCheckAt > frozen, { what: 'checks to resume' });
  await toolbarShows(popup, 'ON');

  await setControl(popup, '[data-area-toggle="outlook"]', false);
  state = await until(() => stored(popup), (now) => !now.check.areas.outlook, { what: 'Outlook to be left out' });
  assert.ok(state.check.areas.teams.live);
  const shown = await cards(popup);
  assert.equal(shown.outlook.chip, 'Off');
  assert.equal(shown.outlook.toggle, false);
  assert.equal(shown.teams.chip, 'Idle');

  // With every area off there is nothing to schedule.
  await setControl(popup, '[data-area-toggle="teams"]', false);
  await until(() => stored(popup), (now) => now.nextCheckAt === null, { what: 'the schedule to be cancelled' });
  await toolbarShows(popup, '');
});

scenario('a change of the remote resolution is followed and pointed out', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { saved } = await markArea(demo, popup, 'teams');

  await demo.evaluate(() => window.demo.set({ res: '720' }));
  await pictureReady(demo, SMALL);
  let state = await checkNow(popup);
  const latest = state.check.areas.teams;
  assert.deepEqual(latest.size, SMALL);
  assert.equal(latest.resized, true);
  assert.deepEqual(state.areas.teams.box, saved.box, 'the marking itself is not rewritten');
  const smallTile = await iconTile(demo, 'teams');
  const smallBox = { x: Math.round((saved.box.x * 2) / 3), y: Math.round((saved.box.y * 2) / 3) };
  await assertShowsIcon(popup, latest.live, 'teams', smallTile, smallBox, 'after the resolution change');

  const card = (await cards(popup)).teams;
  assert.equal(card.chip, 'Idle');
  assert.deepEqual(card.hints, [
    'The remote screen is now 1280×720; this area was marked at 1920×1080. Check that the box still covers the icon, or re-mark it.',
  ]);

  // Detection carries on at the new resolution, with the idle look scaled to it.
  assert.equal(latest.state, 'idle');
  assert.ok(latest.metrics.iconMatch > 0.8, `icon match ${latest.metrics.iconMatch}`);
  await setBadge(demo, 'teams', 4);
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'badge');
  assert.equal((await cards(popup)).teams.chip, 'Badge detected');

  await demo.evaluate(() => window.demo.set({ res: '1080' }));
  await pictureReady(demo, HD);
  await setBadge(demo, 'teams', 4);
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.resized, false);
  assert.equal(state.check.areas.teams.state, 'badge');
  assert.deepEqual((await cards(popup)).teams.hints, []);
});

scenario('"Re-capture idle look" and "Re-mark area" replace what was saved', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const first = await markArea(demo, popup, 'teams');

  const spot = badgeSpot(first.tile, first.saved.box);
  await demo.evaluate(() => window.demo.set({ teams: 2 }));
  // Wait for the demo's video to show the badge before asking for the new idle look.
  await until(
    async () => pixel(popup, (await checkNow(popup)).check.areas.teams.live, spot.x, spot.y),
    (colour) => colour[0] > 220 && colour[1] < 100,
    { what: 'the badge to reach the stream' },
  );
  await press(popup, '[data-action="recapture"][data-area="teams"]');
  let state = await until(() => stored(popup), (now) => now.areas.teams.idle !== first.saved.idle, { what: 'a new idle look' });
  assertColor(await pixel(popup, state.areas.teams.idle, spot.x, spot.y), COLORS.badge, 'the new idle look has the badge');
  assert.deepEqual(state.areas.teams.box, first.saved.box);

  // An extra Dock app moves the icons; re-marking follows the icon to its new place.
  await demo.evaluate(() => window.demo.set({ teams: 0, extra: 2 }));
  await streamShowsIcon(demo, 'teams');
  const second = await markArea(demo, popup, 'teams');
  assert.notEqual(second.saved.box.x, first.saved.box.x);
  await assertShowsIcon(popup, second.saved.idle, 'teams', second.tile, second.saved.box, 're-marked idle look');
});

scenario('marking can be cancelled, and unusable boxes are refused', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const tile = await iconTile(demo, 'teams');
  const box = boxAround(tile);
  const corner = await toPage(demo, { x: box.x, y: box.y });
  const far = await toPage(demo, { x: box.x + box.w, y: box.y + box.h });

  await startMarking(demo, popup, 'teams');
  await demo.keyboard.press('Escape');
  await until(() => overlayShown(demo), (shown) => !shown, { what: 'the overlay to close on Esc' });
  assert.equal((await stored(popup)).areas, undefined);

  await startMarking(demo, popup, 'teams');
  const refused = [
    ['a click without a drag', corner, { x: corner.x + 1, y: corner.y + 1 }],
    ['a box of a few pixels', corner, { x: corner.x + 5, y: corner.y + 5 }],
    ['a box on the page, off the picture', { x: 200, y: 5 }, { x: 260, y: 30 }],
    ['a box over most of the screen', await toPage(demo, { x: 100, y: 100 }), await toPage(demo, { x: 1800, y: 1000 })],
  ];
  for (const [what, from, to] of refused) {
    await drag(demo, from, to);
    await sleep(300);
    assert.equal((await stored(popup)).areas, undefined, `${what} is not saved`);
    assert.equal(await overlayShown(demo), true, `the overlay stays after ${what}`);
  }

  // The same overlay then accepts a proper box.
  await drag(demo, corner, far);
  const state = await until(() => stored(popup), (now) => now.areas?.teams, { what: 'the proper box to be saved' });
  assertBox(state.areas.teams.box, box, 'teams box');
});

scenario('problems with the watched tab are reported, and reading resumes by itself', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { tile, saved } = await markArea(demo, popup, 'teams');

  // Reloading the page removes the page scripts; the next check puts them back.
  await demo.reload({ waitUntil: 'load' });
  await pictureReady(demo);
  let state = await checkNow(popup);
  assert.equal(state.check.tabProblem, null);
  await assertShowsIcon(popup, state.check.areas.teams.live, 'teams', tile, saved.box, 'after a page reload');

  const url = demo.url();
  await demo.close();
  state = await checkNow(popup);
  assert.equal(state.check.tabProblem, 'missing');
  let card = (await cards(popup)).teams;
  assert.equal(card.chip, 'Tab not found');
  assert.equal(card.chipKind, 'lost');
  assert.equal(card.live, null);
  assert.deepEqual(card.buttons, { 'Re-mark area': false, 'Re-capture idle look': false });
  assert.deepEqual(card.hints, ['The watched tab is not open. Pick it again.']);

  // Opened again at the same address, it is found and read without re-marking.
  const again = await chrome.open(url);
  await pictureReady(again);
  state = await checkNow(popup);
  assert.equal(state.check.tabProblem, null);
  await assertShowsIcon(popup, state.check.areas.teams.live, 'teams', tile, saved.box, 'after reopening the tab');
  card = (await cards(popup)).teams;
  assert.equal(card.chip, 'Idle');
});

scenario('a watched tab that shows no remote screen is reported as such', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { saved } = await markArea(demo, popup, 'teams');

  // The same tab moves on to a page without any picture.
  await demo.goto(chrome.testPageUrl('notes'), { waitUntil: 'load' });
  const state = await checkNow(popup);
  assert.equal(state.check.tabProblem, null);
  assert.deepEqual(state.check.areas.teams, { problem: 'no-stream' });
  const card = (await cards(popup)).teams;
  assert.equal(card.chip, 'Screen not found');
  assert.equal(card.live, null);
  assert.deepEqual(card.hints, ['The remote screen picture was not found on the watched tab.']);

  const notice = () => popup.$eval('#notice', (note) => (note.hidden ? null : note.textContent));
  assert.equal(await notice(), null);
  await press(popup, '[data-action="recapture"][data-area="teams"]');
  await until(notice, Boolean, { what: 'the note about the idle look' });
  assert.equal(await notice(), 'The idle look was not changed: BadgeWatch could not read the remote screen on the watched tab.');
  assert.equal((await stored(popup)).areas.teams.idle, saved.idle);

  // Marking there is refused on the spot, and the next action clears the note.
  await startMarking(demo, popup, 'teams');
  assert.equal(await notice(), null);
  await drag(demo, { x: 100, y: 100 }, { x: 180, y: 180 });
  await sleep(300);
  assert.equal(await overlayShown(demo), true);
  assert.deepEqual((await stored(popup)).areas.teams.box, saved.box);
});

scenario('without a chosen tab, marking is not offered', async (chrome) => {
  await chrome.open(chrome.demoUrl());
  const popup = await chrome.openPopup();
  const state = await cards(popup);
  assert.deepEqual(state.teams.buttons, { 'Mark area': false });
  assert.deepEqual(state.outlook.buttons, { 'Mark area': false });
  assert.equal(await popup.$eval('#checkInfo', (info) => info.textContent), 'No check yet');
});

scenario('the detection window shows the live crops and saves screenshots', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');

  await press(popup, '[data-action="open-detection"]');
  const detection = await chrome.waitForExtensionPage('detection/detection.html');
  await detection.waitForSelector('.area');
  assert.equal(await detection.title(), 'BadgeWatch – detection');

  const state = await until(() => cards(detection), (now) => now.teams.chip === 'Idle', { what: 'the detection window to show the crop' });
  assert.deepEqual(state.teams.buttons, { 'Save screenshot': true });
  assert.deepEqual(state.teams.metrics, { 'Red badge area': '0.0%', 'Alerts at': '1.8%', 'Icon match': '100%' });
  assert.equal(state.teams.toggle, null);
  assert.equal(state.outlook.chip, 'Not marked');
  assert.deepEqual(state.outlook.buttons, {});
  assert.match(await detection.$eval('#streamInfo', (info) => info.textContent), /^Screen: video 1920×1080 · tab (visible|hidden)/);
  assert.match(await detection.$eval('#checkInfo', (info) => info.textContent), /^Last check \d\d:\d\d:\d\d/);

  // "Save screenshot" downloads the live crop under a dated name.
  const download = await detection.evaluate(() => {
    let saved = null;
    HTMLAnchorElement.prototype.click = function click() {
      saved = { href: this.href, name: this.download };
    };
    document.querySelector('[data-action="save-shot"]').click();
    return saved;
  });
  assert.match(download.name, /^badgewatch-teams-\d{8}-\d{6}\.png$/);
  assert.equal(download.href, (await stored(detection)).check.areas.teams.live);

  // "Check now" works from here too, and a second click on the link reuses the window.
  const before = (await stored(detection)).check.lastCheckAt;
  await press(detection, '[data-action="check-now"]');
  await until(() => stored(detection), (now) => now.check.lastCheckAt > before, { what: 'a check from the detection window' });
  await press(popup, '[data-action="open-detection"]');
  await sleep(500);
  const windows = await popup.evaluate(async () => (await chrome.tabs.query({})).filter((tab) => tab.url.includes('detection.html')).length);
  assert.equal(windows, 1);
});

scenario('checks carry on after Chrome stops the background worker', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await press(popup, '[data-view="settings"]');
  await setControl(popup, '#interval', '2');
  await until(() => stored(popup), (now) => now.settings.intervalSeconds === 2, { what: 'the interval' });

  await chrome.stopWorker();
  const before = (await stored(popup)).check.lastCheckAt;
  const state = await until(() => stored(popup), (now) => now.check.lastCheckAt > before, { timeout: 45_000, what: 'a check after the worker was stopped' });
  assert.equal(state.check.tabProblem, null);
  assert.ok(state.check.areas.teams.live);
});
