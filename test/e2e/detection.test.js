import assert from 'node:assert/strict';
import {
  COLORS, assertShowsIcon, cards, checkNow, markArea, openDemo, press, setBadge, setControl, setDemo, streamShowsIcon, toolbar,
  toolbarShows,
} from './demo.js';
import { scenario, sleep, stored, until } from './harness.js';

const GREEN = [6, 118, 71];
const RED = [217, 45, 32];
const AMBER = [181, 71, 8];

const percent = (text) => Number(text.replace('%', ''));

/** Waits for a scheduled or requested check to bring an area to the given state. */
function stateBecomes(popup, areaId, wanted) {
  return until(() => stored(popup), (now) => now.check?.areas?.[areaId]?.state === wanted, { what: `${areaId} to become "${wanted}"` });
}

scenario('a badge is detected on each icon, and clears again', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await markArea(demo, popup, 'outlook');

  let shown = await until(() => cards(popup), (now) => now.outlook.chip === 'Idle', { what: 'both areas idle' });
  for (const areaId of ['teams', 'outlook']) {
    assert.equal(shown[areaId].chip, 'Idle');
    assert.deepEqual(shown[areaId].metrics, { 'Red badge area': '0.0%', 'Alerts at': '1.8%', 'Icon match': '100%' });
  }
  assert.deepEqual(await toolbarShows(popup, 'ON'), { text: 'ON', color: GREEN });

  await setBadge(demo, 'teams', 1);
  let state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'badge');
  assert.equal(state.check.areas.outlook.state, 'idle');
  shown = await cards(popup);
  assert.equal(shown.teams.chip, 'Badge detected');
  assert.equal(shown.teams.chipKind, 'hit');
  assert.equal(shown.outlook.chip, 'Idle');
  const area = percent(shown.teams.metrics['Red badge area']);
  assert.ok(area > 5 && area < 12, `a one-digit badge covers ${area}% of the box`);
  assert.ok(percent(shown.teams.metrics['Icon match']) >= 95);
  assert.deepEqual(await toolbarShows(popup, '!'), { text: '!', color: RED });

  // A wide badge on the other icon, then the first one is read.
  await setBadge(demo, 'outlook', 128);
  await setBadge(demo, 'teams', 0);
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'idle');
  assert.equal(state.check.areas.outlook.state, 'badge');
  shown = await cards(popup);
  assert.equal(shown.teams.chip, 'Idle');
  assert.equal(shown.outlook.chip, 'Badge detected');
  assert.equal((await toolbar(popup)).text, '!');

  await setBadge(demo, 'outlook', 0);
  state = await checkNow(popup);
  assert.equal(state.check.areas.outlook.state, 'idle');
  assert.equal(state.areas.teams.moved, undefined, 'nothing moved');
  await toolbarShows(popup, 'ON');
});

for (const mode of ['canvas', 'img']) {
  scenario(`a badge is detected on a ${mode} stream`, async (chrome) => {
    const { demo, popup } = await openDemo(chrome, { mode });
    await markArea(demo, popup, 'outlook');
    await setBadge(demo, 'outlook', 7);
    assert.equal((await checkNow(popup)).check.areas.outlook.state, 'badge');
    await setBadge(demo, 'outlook', 0);
    assert.equal((await checkNow(popup)).check.areas.outlook.state, 'idle');
  });
}

scenario('a scheduled check finds the badge without being asked', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await press(popup, '[data-view="settings"]');
  await setControl(popup, '#interval', '2');
  await stateBecomes(popup, 'teams', 'idle');

  await setBadge(demo, 'teams', 3);
  await stateBecomes(popup, 'teams', 'badge');
  await toolbarShows(popup, '!');
  await setBadge(demo, 'teams', 0);
  await stateBecomes(popup, 'teams', 'idle');
  await toolbarShows(popup, 'ON');
});

scenario('a change that is gone at the second look does not count', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await stateBecomes(popup, 'teams', 'idle');

  // The badge is there for the first look and gone a moment later.
  await setBadge(demo, 'teams', 1);
  const before = (await stored(popup)).check.lastCheckAt;
  const started = Date.now();
  await press(popup, '[data-action="check-now"]');
  await sleep(350);
  await demo.evaluate(() => window.demo.set({ teams: 0 }));
  const state = await until(() => stored(popup), (now) => now.check.lastCheckAt > before, { what: 'the check to finish' });
  assert.ok(Date.now() - started >= 1000, 'the check waited for its second look');
  assert.equal(state.check.areas.teams.state, 'idle');
  assert.equal((await cards(popup)).teams.chip, 'Idle');
  assert.equal((await toolbar(popup)).text, 'ON');

  // An unchanged area is settled with a single look.
  const quick = Date.now();
  await checkNow(popup);
  assert.ok(Date.now() - quick < 900, 'no second look when nothing changed');
});

scenario('the box follows the icon when the Dock gains or loses an app', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const teams = await markArea(demo, popup, 'teams');
  const outlook = await markArea(demo, popup, 'outlook');

  // One more app in the Dock pushes every icon 39 pixels to the right.
  await demo.evaluate(() => window.demo.set({ extra: 1 }));
  let tile = await streamShowsIcon(demo, 'teams');
  await streamShowsIcon(demo, 'outlook');
  let state = await checkNow(popup);
  for (const [areaId, marked] of [['teams', teams], ['outlook', outlook]]) {
    const { box, moved } = state.areas[areaId];
    assert.deepEqual(box, marked.saved.box, `the ${areaId} marking itself is kept`);
    assert.deepEqual(moved, { x: box.x + 39, y: box.y, size: { width: 1920, height: 1080 } });
    assert.equal(state.check.areas[areaId].state, 'idle');
    assert.ok(state.check.areas[areaId].metrics.iconMatch > 0.95);
  }
  await assertShowsIcon(popup, state.check.areas.teams.live, 'teams', tile, state.areas.teams.moved, 'the crop at the new place');
  assert.equal((await cards(popup)).teams.chip, 'Idle');

  // Detection works at the new place.
  await setBadge(demo, 'teams', 2);
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'badge');

  // The app is closed again and the icons slide back, with the badge still on.
  await demo.evaluate(() => window.demo.set({ extra: 0 }));
  tile = await streamShowsIcon(demo, 'teams');
  state = await checkNow(popup);
  assert.equal(state.areas.teams.moved.x, teams.saved.box.x);
  assert.equal(state.check.areas.teams.state, 'badge', 'the badge is not lost by the move');
  assert.equal(state.check.areas.outlook.state, 'idle');

  // Re-marking starts afresh.
  await setBadge(demo, 'teams', 0);
  const again = await markArea(demo, popup, 'teams');
  assert.equal(again.saved.moved, undefined);
});

scenario('with following switched off, a moved icon is reported and not followed', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { saved } = await markArea(demo, popup, 'teams');
  await press(popup, '[data-view="settings"]');
  assert.equal(await popup.$eval('#followDock', (input) => input.checked), true);
  const before = (await stored(popup)).check.lastCheckAt;
  await setControl(popup, '#followDock', false);
  await until(() => stored(popup), (now) => now.settings.followDock === false && now.check.lastCheckAt > before, {
    what: 'the setting to be saved, and the check it starts to finish',
  });

  await demo.evaluate(() => window.demo.set({ extra: 2 }));
  await streamShowsIcon(demo, 'teams');
  let state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'lost');
  assert.equal(state.areas.teams.moved, undefined);
  const card = (await cards(popup)).teams;
  assert.equal(card.chip, 'Icon not found');
  assert.equal(card.chipKind, 'lost');
  assert.equal(card.metrics['Red badge area'], '–');
  assert.ok(percent(card.metrics['Icon match']) < 60);
  assert.equal(card.hints.length, 1);
  assert.match(card.hints[0], /^The icon is not where it was marked/);
  assert.deepEqual(await toolbarShows(popup, '?'), { text: '?', color: AMBER });

  // Switching it back on looks for the icon straight away.
  await setControl(popup, '#followDock', true);
  state = await stateBecomes(popup, 'teams', 'idle');
  assert.equal(state.areas.teams.moved.x, saved.box.x + 78);
  await toolbarShows(popup, 'ON');
});

scenario('a hidden Dock is reported as "Icon not found", and the icon is found again', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { tile, saved } = await markArea(demo, popup, 'teams');
  await markArea(demo, popup, 'outlook');
  await setBadge(demo, 'teams', 1);
  assert.equal((await checkNow(popup)).check.areas.teams.state, 'badge');

  // Where the Teams tile was, the desktop now shows.
  const onTile = { x: tile.x + tile.size * 0.2, y: tile.y + tile.size * 0.8 };
  await demo.evaluate(() => window.demo.set({ dockHidden: true }));
  await until(
    async () => (await checkNow(popup)).check.areas,
    (areas) => areas.teams.state === 'lost' && areas.outlook.state === 'lost',
    { what: 'both icons to be reported as not found' },
  );
  let state = await stored(popup);
  assert.equal(state.areas.teams.moved, undefined, 'the box stays where it was');
  const shown = await cards(popup);
  assert.equal(shown.teams.chip, 'Icon not found');
  assert.equal(shown.outlook.chip, 'Icon not found');
  assert.equal(shown.teams.metrics['Red badge area'], '–');
  assert.equal((await toolbar(popup)).text, '?');

  await setDemo(demo, { dockHidden: false }, onTile, COLORS.teams, 'the Dock again');
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'badge');
  assert.equal(state.check.areas.outlook.state, 'idle');
  assert.deepEqual(state.areas.teams.box, saved.box);
  assert.equal((await toolbar(popup)).text, '!');
});

scenario('the mouse pointer and the window behind the Dock do not disturb detection', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  const { tile } = await markArea(demo, popup, 'teams');
  await markArea(demo, popup, 'outlook');
  const inPointer = { x: tile.x + tile.size * 0.45 + 3, y: tile.y + tile.size * 0.4 + 11 };
  const inWindow = { x: 960, y: 540 };

  await setDemo(demo, { pointer: 'teams' }, inPointer, [0, 0, 0], 'the pointer on the Teams icon');
  let state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'idle');
  assert.ok(state.check.areas.teams.metrics.iconMatch < 1, 'the pointer is in the crop');

  await setBadge(demo, 'teams', 1);
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'badge', 'a badge under the pointer');

  const windows = { light: [242, 243, 245], dark: [30, 31, 36], red: [224, 53, 43] };
  for (const [backdrop, colour] of Object.entries(windows)) {
    await setDemo(demo, { backdrop }, inWindow, colour, `a ${backdrop} window`);
    state = await checkNow(popup);
    assert.equal(state.check.areas.teams.state, 'badge', `Teams badge over a ${backdrop} window`);
    assert.equal(state.check.areas.outlook.state, 'idle', `Outlook without a badge over a ${backdrop} window`);
    assert.equal(state.areas.outlook.moved, undefined);
  }

  await setBadge(demo, 'teams', 0);
  state = await checkNow(popup);
  assert.equal(state.check.areas.teams.state, 'idle', 'no badge over the red window');
});

scenario('the sensitivity setting is saved and applied at once', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await setBadge(demo, 'teams', 1);
  await checkNow(popup);
  await press(popup, '[data-view="settings"]');
  assert.equal(await popup.$eval('#sensitivity', (input) => input.value), '5');
  assert.match(await popup.$eval('#sensitivityHint', (hint) => hint.textContent), /at least 1\.8% of the marked box/);

  // Dragging shows what the step means before it is saved.
  await popup.evaluate(() => {
    const slider = document.querySelector('#sensitivity');
    slider.value = '10';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.match(await popup.$eval('#sensitivityHint', (hint) => hint.textContent), /at least 0\.6% of the marked box/);
  assert.equal((await stored(popup)).settings?.sensitivity, undefined, 'not saved until the slider is let go');

  await setControl(popup, '#sensitivity', '1');
  const state = await until(
    () => stored(popup),
    (now) => now.check.areas.teams.metrics.threshold > 0.04,
    { what: 'a check with the new sensitivity' },
  );
  assert.equal(state.settings.sensitivity, 1);
  assert.equal(state.check.areas.teams.state, 'badge', 'a normal badge counts at the lowest sensitivity too');
  const card = (await cards(popup)).teams;
  assert.equal(card.metrics['Alerts at'], '4.3%');
  assert.match(await popup.$eval('#sensitivityHint', (hint) => hint.textContent), /at least 4\.3% of the marked box/);

  // The setting survives the popup being closed and opened.
  await popup.close();
  const reopened = await chrome.openPopup();
  assert.equal(await reopened.$eval('#sensitivity', (input) => input.value), '1');
  assert.equal(await reopened.$eval('#followDock', (input) => input.checked), true);
});
