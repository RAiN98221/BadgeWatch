import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveWatchedTab, sameSaved, savedFrom, tabLabel, watchableTabs } from '../../extension/core/watched-tab.js';

const pikvm = { id: 11, windowId: 1, url: 'https://pikvm.local/kvm/', title: 'PiKVM Session' };
const notes = { id: 12, windowId: 1, url: 'https://example.com/notes?page=2', title: 'Project notes' };
const tabs = [pikvm, notes];

test('watchableTabs keeps only ordinary web pages', () => {
  const all = [
    pikvm,
    { id: 1, url: 'chrome://extensions/', title: 'Extensions' },
    { id: 2, url: 'chrome-extension://abc/popup/popup.html', title: 'BadgeWatch' },
    { id: 3, url: 'file:///C:/page.html', title: 'Local file' },
    { id: 4, url: 'http://localhost:8377/', title: 'Demo' },
    { id: -1, url: 'https://example.com/', title: 'No real id' },
    { url: 'https://example.com/', title: 'No id' },
    { id: 5, title: 'No url' },
  ];
  assert.deepEqual(watchableTabs(all).map((tab) => tab.id), [11, 4]);
});

test('nothing saved', () => {
  assert.deepEqual(resolveWatchedTab(null, tabs, true), { status: 'none', tab: null });
  assert.deepEqual(resolveWatchedTab(undefined, tabs, false), { status: 'none', tab: null });
});

test('same session: the saved id is trusted even after the tab navigates', () => {
  const saved = savedFrom(pikvm, 's1');
  const moved = { ...pikvm, url: 'https://pikvm.local/login/', title: 'PiKVM Login' };
  assert.deepEqual(resolveWatchedTab(saved, [moved, notes], true), { status: 'found', tab: moved });
});

test('new session: the saved id counts only if the tab still shows the saved page', () => {
  const saved = savedFrom(pikvm, 's1');
  assert.equal(resolveWatchedTab(saved, tabs, false).tab, pikvm);

  // After a restart the old id belongs to an unrelated tab, and the page has a new id.
  const unrelated = { id: 11, url: 'https://news.example/', title: 'News' };
  const reopened = { ...pikvm, id: 40 };
  assert.deepEqual(resolveWatchedTab(saved, [unrelated, reopened], false), { status: 'found', tab: reopened });
  assert.deepEqual(resolveWatchedTab(saved, [unrelated, notes], false), { status: 'missing', tab: null });
});

test('a closed tab is found again by address, preferring an exact match', () => {
  const saved = savedFrom(notes, 's1');
  const samePage = { id: 30, url: 'https://example.com/notes?page=9', title: 'Project notes' };
  const exact = { id: 31, url: notes.url, title: 'Project notes' };
  assert.equal(resolveWatchedTab(saved, [pikvm, samePage, exact], true).tab, exact);
  assert.equal(resolveWatchedTab(saved, [pikvm, samePage], true).tab, samePage);
  assert.deepEqual(resolveWatchedTab(saved, [pikvm], true), { status: 'missing', tab: null });
});

test('a different path or site is not the saved page', () => {
  const saved = savedFrom(pikvm, 's1');
  const otherPath = { id: 50, url: 'https://pikvm.local/kvm/other', title: 'Other' };
  const otherSite = { id: 51, url: 'https://pikvm2.local/kvm/', title: 'Other PiKVM' };
  assert.equal(resolveWatchedTab(saved, [otherPath, otherSite], false).status, 'missing');
});

test('an unusable saved address never matches by address', () => {
  const saved = { tabId: 99, url: 'not a url', title: 'Broken', sessionId: 's1' };
  assert.equal(resolveWatchedTab(saved, tabs, false).status, 'missing');
  assert.equal(resolveWatchedTab({ ...saved, tabId: 11 }, tabs, false).status, 'missing');
  assert.equal(resolveWatchedTab({ ...saved, tabId: 11 }, tabs, true).tab, pikvm);
});

test('savedFrom and sameSaved', () => {
  const saved = savedFrom(pikvm, 's1');
  assert.deepEqual(saved, { tabId: 11, url: 'https://pikvm.local/kvm/', title: 'PiKVM Session', sessionId: 's1' });
  assert.equal(sameSaved(saved, savedFrom(pikvm, 's1')), true);
  assert.equal(sameSaved(saved, savedFrom(pikvm, 's2')), false);
  assert.equal(sameSaved(saved, savedFrom({ ...pikvm, title: 'Renamed' }, 's1')), false);
  assert.equal(sameSaved(null, saved), false);
  assert.equal(savedFrom({ id: 1, url: 'https://a.example/' }, 's1').title, '');
});

test('tabLabel', () => {
  assert.equal(tabLabel(pikvm), 'PiKVM Session · pikvm.local');
  assert.equal(tabLabel({ url: 'https://pikvm.local/kvm/', title: 'pikvm.local – KVM' }), 'pikvm.local – KVM');
  assert.equal(tabLabel({ url: 'https://pikvm.local/kvm/', title: '   ' }), 'pikvm.local');
  assert.equal(tabLabel({ url: 'nonsense', title: '' }), 'Untitled tab');
  assert.equal(tabLabel({ url: 'nonsense', title: 'Odd tab' }), 'Odd tab');
  const long = tabLabel({ url: 'https://example.com/', title: 'x'.repeat(200) });
  assert.equal(long, `${'x'.repeat(59)}… · example.com`);
});
