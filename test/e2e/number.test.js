import assert from 'node:assert/strict';
import { cards, checkNow, markArea, openDemo, press, setBadge } from './demo.js';
import { scenario, sleep, stored, until } from './harness.js';

/** Reads the badge number after a check, as stored and as the card shows it. */
async function numberAfterCheck(popup, areaId) {
  const state = await checkNow(popup);
  return { ...state.check.areas[areaId], shown: (await cards(popup))[areaId].metrics['Badge number'] };
}

const notice = (popup) => popup.$eval('#notice', (note) => (note.hidden ? null : { text: note.textContent, good: note.classList.contains('good') }));
const teachForm = (popup) => popup.$('.teach');
const type = (popup, text) => popup.$eval('[data-teach-input]', (input, value) => { input.value = value; }, text);

scenario('the number on a badge is read and shown', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await markArea(demo, popup, 'outlook');
  assert.equal((await cards(popup)).teams.metrics['Badge number'], undefined, 'no number row without a badge');

  for (const count of [1, 12, 47, 128, 999]) {
    await setBadge(demo, 'teams', count);
    const read = await numberAfterCheck(popup, 'teams');
    assert.equal(read.state, 'badge');
    assert.equal(read.number, count);
    assert.equal(read.reading.text, String(count));
    assert.match(read.shown, new RegExp(`^${count} \\(\\d+% match\\)$`));
  }

  // The two areas are read apart from each other.
  await setBadge(demo, 'outlook', 5);
  const state = await checkNow(popup);
  assert.equal(state.check.areas.teams.number, 999);
  assert.equal(state.check.areas.outlook.number, 5);

  // The detection window shows the number too, without the means to correct it.
  await press(popup, '[data-action="open-detection"]');
  const detection = await chrome.waitForExtensionPage('detection/detection.html');
  const shown = await until(() => cards(detection), (now) => now.outlook?.metrics['Badge number'], { what: 'the detection window' });
  assert.match(shown.teams.metrics['Badge number'], /^999 \(\d+% match\)$/);
  assert.match(shown.outlook.metrics['Badge number'], /^5 \(\d+% match\)$/);
  assert.equal(await detection.$('[data-action="correct"]'), null);
  assert.ok(await popup.$('[data-action="correct"][data-area="teams"]'));

  await setBadge(demo, 'teams', 0);
  const cleared = await numberAfterCheck(popup, 'teams');
  assert.equal(cleared.state, 'idle');
  assert.equal(cleared.number, null);
  assert.equal(cleared.shown, undefined);
  assert.equal(await popup.$('[data-action="correct"][data-area="teams"]'), null, 'nothing to correct without a badge');
});

scenario('a new number counts only when a second look agrees', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');
  await setBadge(demo, 'teams', 2);
  assert.equal((await numberAfterCheck(popup, 'teams')).number, 2);

  // The number goes up: the check takes its second look and then shows it.
  await setBadge(demo, 'teams', 3);
  let started = Date.now();
  assert.equal((await numberAfterCheck(popup, 'teams')).number, 3);
  assert.ok(Date.now() - started >= 1000, 'the check waited for its second look');

  // A number that is there for one look only changes nothing.
  await setBadge(demo, 'teams', 8);
  const before = (await stored(popup)).check.lastCheckAt;
  started = Date.now();
  await press(popup, '[data-action="check-now"]');
  await sleep(350);
  await demo.evaluate(() => window.demo.set({ teams: 3 }));
  const state = await until(() => stored(popup), (now) => now.check.lastCheckAt > before, { what: 'the check to finish' });
  assert.ok(Date.now() - started >= 1000);
  assert.equal(state.check.areas.teams.number, 3);
  assert.equal(state.check.areas.teams.state, 'badge');

  // Unchanged, it needs one look.
  started = Date.now();
  assert.equal((await numberAfterCheck(popup, 'teams')).number, 3);
  assert.ok(Date.now() - started < 900);
});

scenario('a number that is not read can be corrected, and its digits are known from then on', async (chrome) => {
  const { demo, popup } = await openDemo(chrome);
  await markArea(demo, popup, 'teams');

  // A handwritten font, whose "3" the built-in shapes do not cover.
  await setBadge(demo, 'teams', 36, 'Comic Sans MS');
  let read = await numberAfterCheck(popup, 'teams');
  assert.equal(read.state, 'badge');
  assert.equal(read.number, null, 'the reader is not sure of this font at first');
  assert.equal(read.shown, '?6 (unclear)');

  // Opening the correction keeps the card still, whatever checks come in.
  assert.equal(await teachForm(popup), null);
  await press(popup, '[data-action="correct"][data-area="teams"]');
  assert.ok(await teachForm(popup));
  assert.equal(await popup.evaluate(() => document.activeElement?.dataset.teachInput), 'teams');
  await type(popup, '3');
  await checkNow(popup);
  assert.equal(await popup.$eval('[data-teach-input]', (input) => input.value), '3', 'a check does not wipe what is being typed');

  // What cannot be learned is refused with a reason.
  for (const [typed, reason] of [['3x', /digits only/], ['', /digits only/], ['123456', /could not find that many digits/]]) {
    await type(popup, typed);
    await press(popup, '[data-action="teach"]');
    const note = await until(() => notice(popup), Boolean, { what: 'the reason' });
    assert.match(note.text, reason, `typing "${typed}"`);
    assert.equal(note.good, false);
    assert.ok(await teachForm(popup), 'the form stays open');
    assert.equal((await stored(popup)).taughtDigits, undefined);
  }

  // Cancel closes it without learning anything.
  await press(popup, '[data-action="stop-correcting"]');
  assert.equal(await teachForm(popup), null);
  assert.equal((await stored(popup)).taughtDigits, undefined);

  // The right number, with Enter.
  await press(popup, '[data-action="correct"][data-area="teams"]');
  await popup.type('[data-teach-input]', '36');
  await popup.keyboard.press('Enter');
  const note = await until(() => notice(popup), (now) => now?.good, { what: 'the confirmation' });
  assert.equal(note.text, 'Learned. BadgeWatch will know these digits from now on.');
  assert.equal(await teachForm(popup), null);
  let state = await stored(popup);
  assert.deepEqual(state.taughtDigits.map((entry) => entry.digit), ['3', '6']);
  assert.equal(state.check.areas.teams.number, 36, 'the badge is read again at once');
  assert.match((await cards(popup)).teams.metrics['Badge number'], /^36 \(\d+% match\)$/);

  // The same digits in another number are now read right.
  await setBadge(demo, 'teams', 63);
  read = await numberAfterCheck(popup, 'teams');
  assert.equal(read.number, 63);

  // Settings tell how much was taught, and can drop it.
  await press(popup, '[data-view="settings"]');
  assert.equal(await popup.$eval('#taughtInfo', (info) => info.textContent), '2 taught digit shapes');
  assert.equal(await popup.$eval('#forgetDigits', (button) => button.disabled), false);
  const reopened = await chrome.openPopup();
  await press(reopened, '[data-view="settings"]');
  assert.equal(await reopened.$eval('#taughtInfo', (info) => info.textContent), '2 taught digit shapes', 'kept when the popup is reopened');
  await reopened.close();

  await press(popup, '[data-action="forget-digits"]');
  state = await until(() => stored(popup), (now) => now.taughtDigits?.length === 0, { what: 'the taught digits to be dropped' });
  await until(() => popup.$eval('#taughtInfo', (info) => info.textContent), (text) => text === 'No taught digits yet', { what: 'the settings to say so' });
  assert.equal(await popup.$eval('#forgetDigits', (button) => button.disabled), true);
  state = await until(() => stored(popup), (now) => now.check.areas.teams.number === null, { what: 'the badge to be read without them' });
  assert.equal(state.check.areas.teams.state, 'badge');
});
