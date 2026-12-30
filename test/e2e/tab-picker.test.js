import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, popupState } from './harness.js';

const REMOTE = 'Remote screen (test page)';
const NOTES = 'Project notes (test page)';

/** Runs one scenario in its own Chrome, and fails it if any page logged an error. */
function scenario(name, run) {
  test(name, async () => {
    const chrome = await launch();
    try {
      await run(chrome);
      assert.deepEqual(chrome.problems, [], 'no page should log an error');
    } finally {
      await chrome.close();
    }
  });
}

/** Picks the tab whose label starts with `title`, and waits for the popup to take it. */
async function choose(popup, title) {
  const value = await popup.evaluate((wanted) => {
    const option = [...document.querySelectorAll('#tabSelect option')].find((o) => o.textContent.startsWith(wanted));
    return option?.value ?? null;
  }, title);
  assert.ok(value, `"${title}" should be in the tab list`);
  await popup.select('#tabSelect', value);
  await popup.waitForFunction(() => !document.querySelector('#showTab').disabled);
  return Number(value);
}

const savedTab = (popup) => popup.evaluate(async () => (await chrome.storage.local.get('watchedTab')).watchedTab ?? null);
const isActive = (popup, tabId) => popup.evaluate(async (id) => (await chrome.tabs.get(id)).active, tabId);

scenario('first run lists the open web pages and asks for a choice', async (chrome) => {
  await chrome.open(chrome.pageUrl('remote'));
  await chrome.open(chrome.pageUrl('notes'));
  const popup = await chrome.openPopup();

  assert.equal(await popup.title(), 'BadgeWatch');
  const state = await popupState(popup);
  assert.equal(state.options.length, 2, 'only the two web pages are listed, not the popup or blank tabs');
  assert.ok(state.options[0].startsWith(REMOTE));
  assert.ok(state.options[1].startsWith(NOTES));
  assert.equal(state.selected, null);
  assert.equal(state.showTabDisabled, true);
  assert.equal(state.hint, 'Pick the tab that shows your PiKVM remote screen.');
  assert.equal(state.hintWarns, false);
  assert.equal(await savedTab(popup), null);
});

scenario('with no web pages open the picker is disabled', async (chrome) => {
  const popup = await chrome.openPopup();
  const state = await popupState(popup);
  assert.deepEqual(state.options, []);
  assert.equal(state.selectDisabled, true);
  assert.equal(state.showTabDisabled, true);
  assert.equal(await popup.$eval('#tabSelect', (select) => select.selectedOptions[0].textContent), 'No web pages are open');
});

scenario('the chosen tab is remembered when the popup is reopened', async (chrome) => {
  await chrome.open(chrome.pageUrl('remote'));
  await chrome.open(chrome.pageUrl('notes'));
  let popup = await chrome.openPopup();
  const tabId = await choose(popup, REMOTE);

  let state = await popupState(popup);
  assert.ok(state.selected.startsWith(REMOTE));
  assert.equal(state.hint, null);
  const saved = await savedTab(popup);
  assert.equal(saved.tabId, tabId);
  assert.equal(saved.url, chrome.pageUrl('remote'));
  assert.equal(saved.title, REMOTE);

  await popup.close();
  popup = await chrome.openPopup();
  state = await popupState(popup);
  assert.ok(state.selected.startsWith(REMOTE));
  assert.equal(state.showTabDisabled, false);
  assert.equal(state.hint, null);
});

scenario('"Show tab" brings the chosen tab to the front', async (chrome) => {
  await chrome.open(chrome.pageUrl('remote'));
  await chrome.open(chrome.pageUrl('notes'));
  const popup = await chrome.openPopup();
  const tabId = await choose(popup, REMOTE);
  assert.equal(await isActive(popup, tabId), false, 'the chosen tab starts in the background');

  await popup.click('#showTab');
  await popup.waitForFunction(async (id) => (await chrome.tabs.get(id)).active, {}, tabId);
});

scenario('the choice survives reloading the extension', async (chrome) => {
  await chrome.open(chrome.pageUrl('remote'));
  await chrome.open(chrome.pageUrl('notes'));
  let popup = await chrome.openPopup();
  const tabId = await choose(popup, NOTES);

  const before = await savedTab(popup);
  assert.equal(before.tabId, tabId);

  await chrome.reloadExtension();
  assert.equal(popup.isClosed(), true, 'reloading closes the extension pages');

  popup = await chrome.openPopup();
  const state = await popupState(popup);
  assert.ok(state.selected.startsWith(NOTES));
  assert.equal(state.hint, null);
  const after = await savedTab(popup);
  assert.equal(after.tabId, tabId);
  assert.notEqual(after.sessionId, before.sessionId, 'the reload started a new session');
});

scenario('a closed tab is reported, and the choice has to be made again', async (chrome) => {
  const remote = await chrome.open(chrome.pageUrl('remote'));
  await chrome.open(chrome.pageUrl('notes'));
  let popup = await chrome.openPopup();
  await choose(popup, REMOTE);
  await popup.close();
  await remote.close();

  popup = await chrome.openPopup();
  let state = await popupState(popup);
  assert.equal(state.selected, null);
  assert.equal(state.showTabDisabled, true);
  assert.equal(state.hint, `"${REMOTE}" is no longer open. Pick the tab again.`);
  assert.equal(state.hintWarns, true);
  assert.equal(state.options.length, 1);

  await choose(popup, NOTES);
  state = await popupState(popup);
  assert.ok(state.selected.startsWith(NOTES));
  assert.equal(state.hint, null);
});

scenario('a tab reopened at the same address is picked up again', async (chrome) => {
  const remote = await chrome.open(chrome.pageUrl('remote'));
  await chrome.open(chrome.pageUrl('notes'));
  let popup = await chrome.openPopup();
  const oldId = await choose(popup, REMOTE);
  await popup.close();
  await remote.close();
  await chrome.open(chrome.pageUrl('remote'));

  popup = await chrome.openPopup();
  const state = await popupState(popup);
  assert.ok(state.selected.startsWith(REMOTE));
  assert.equal(state.hint, null);
  const saved = await savedTab(popup);
  assert.notEqual(saved.tabId, oldId);
  assert.equal(saved.url, chrome.pageUrl('remote'));
});

scenario('"Show tab" on a tab closed meanwhile reports it instead of failing', async (chrome) => {
  const remote = await chrome.open(chrome.pageUrl('remote'));
  const popup = await chrome.openPopup();
  await choose(popup, REMOTE);
  await remote.close();

  await popup.click('#showTab');
  await popup.waitForFunction(() => !document.querySelector('#tabHint').hidden);
  const state = await popupState(popup);
  assert.equal(state.hint, `"${REMOTE}" is no longer open. Pick the tab again.`);
  assert.equal(state.showTabDisabled, true);
});
