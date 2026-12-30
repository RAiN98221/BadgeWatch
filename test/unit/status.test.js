import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaStatus, badgeNumberText, checkInfoText, clock, metricRows, streamInfoText, toolbarBadge } from '../../extension/core/status.js';

const area = { box: { x: 0, y: 0, w: 80, h: 80 } };
const good = { area, enabled: true, watching: true, check: { tabProblem: null }, latest: { live: 'data:image/png;base64,AAAA', state: 'idle' } };
const label = (overrides) => areaStatus({ ...good, ...overrides }).label;

test('areaStatus: the normal states', () => {
  assert.deepEqual(areaStatus(good), { key: 'idle', label: 'Idle' });
  assert.deepEqual(areaStatus({ ...good, latest: { state: 'badge' } }), { key: 'hit', label: 'Badge detected' });
  const lost = areaStatus({ ...good, latest: { state: 'lost' } });
  assert.equal(lost.key, 'lost');
  assert.equal(lost.label, 'Icon not found');
  assert.ok(lost.detail.length > 10);
  assert.deepEqual(areaStatus({ ...good, latest: undefined }), { key: 'none', label: 'Waiting' });
  assert.deepEqual(areaStatus({ ...good, latest: { live: 'data:image/png;base64,AAAA' } }), { key: 'none', label: 'Waiting' }, 'read, not yet confirmed');
  assert.deepEqual(areaStatus({ ...good, area: undefined }), { key: 'none', label: 'Not marked' });
  assert.deepEqual(areaStatus({ ...good, watching: false }), { key: 'none', label: 'Paused' });
  assert.deepEqual(areaStatus({ ...good, enabled: false }), { key: 'none', label: 'Off' });
});

test('areaStatus: what wins when several things apply', () => {
  const broken = { check: { tabProblem: 'missing' }, latest: { problem: 'no-stream', state: 'badge' } };
  assert.equal(label({ ...broken, area: undefined, watching: false, enabled: false }), 'Not marked');
  assert.equal(label({ ...broken, watching: false, enabled: false }), 'Paused');
  assert.equal(label({ ...broken, enabled: false }), 'Off');
  assert.equal(label(broken), 'Tab not found');
});

test('areaStatus: problems carry an explanation', () => {
  for (const [tabProblem, expected] of [['none', 'No tab chosen'], ['missing', 'Tab not found'], ['unreachable', "Can't read tab"]]) {
    const status = areaStatus({ ...good, check: { tabProblem } });
    assert.equal(status.key, 'lost');
    assert.equal(status.label, expected);
    assert.ok(status.detail.length > 10);
  }
  for (const [problem, expected] of [['no-stream', 'Screen not found'], ['not-ready', 'Screen not ready'], ['blocked', 'Screen blocked']]) {
    const status = areaStatus({ ...good, latest: { problem } });
    assert.equal(status.key, 'lost');
    assert.equal(status.label, expected);
    assert.ok(status.detail.length > 10);
  }
});

test('toolbarBadge sums up the areas that are marked and switched on', () => {
  const settings = { watching: true, enabled: { teams: true, outlook: true } };
  const areas = { teams: area, outlook: area };
  const check = (teams, outlook, tabProblem = null) => ({ tabProblem, areas: { teams, outlook } });
  const text = (model) => toolbarBadge(model).text;

  assert.deepEqual(toolbarBadge({ settings, areas, check: check({ state: 'idle' }, { state: 'idle' }) }), { text: 'ON', color: '#067647' });
  assert.deepEqual(toolbarBadge({ settings, areas, check: check({ state: 'idle' }, { state: 'badge' }) }), { text: '!', color: '#d92d20' });
  assert.deepEqual(toolbarBadge({ settings, areas, check: check({ state: 'lost' }, { state: 'idle' }) }), { text: '?', color: '#b54708' });
  assert.equal(text({ settings, areas, check: check({ state: 'lost' }, { state: 'badge' }) }), '!', 'a badge outranks a lost icon');
  assert.equal(text({ settings, areas, check: check({ problem: 'no-stream' }, { state: 'idle' }) }), '?');
  assert.equal(text({ settings, areas, check: check(undefined, undefined, 'missing') }), '?');
  assert.equal(text({ settings, areas, check: check(undefined, { state: 'idle' }) }), 'ON', 'an area that is waiting for its first check');

  // What is paused, switched off or not marked does not count.
  assert.equal(text({ settings: { ...settings, watching: false }, areas, check: check({ state: 'badge' }, { state: 'badge' }) }), '');
  const teamsOff = { watching: true, enabled: { teams: false, outlook: true } };
  assert.equal(text({ settings: teamsOff, areas, check: check({ state: 'badge' }, { state: 'idle' }) }), 'ON');
  assert.equal(text({ settings, areas: { outlook: area }, check: check({ state: 'lost' }, { state: 'idle' }) }), 'ON');
  assert.equal(text({ settings, areas: {}, check: check(undefined, undefined, 'none') }), '');
  assert.equal(text({ settings: { watching: true, enabled: { teams: false, outlook: false } }, areas, check: check() }), '');
});

test('metricRows shows the numbers behind a status', () => {
  const metrics = { badgeArea: 0.0642, threshold: 0.018, iconMatch: 0.914 };
  assert.deepEqual(metricRows({ state: 'badge', metrics, number: 12, reading: { text: '12', score: 0.874 } }), [
    ['Red badge area', '6.4%'], ['Alerts at', '1.8%'], ['Icon match', '91%'], ['Badge number', '12 (87% match)'],
  ]);
  assert.deepEqual(metricRows({ state: 'idle', metrics: { badgeArea: 0, threshold: 0.006, iconMatch: 1 }, number: null, reading: null }), [
    ['Red badge area', '0.0%'], ['Alerts at', '0.6%'], ['Icon match', '100%'],
  ]);
  // Without the icon, red in the box says nothing about a badge.
  const lost = metricRows({ state: 'lost', metrics: { badgeArea: 0.05, threshold: 0.018, iconMatch: 0.12 }, number: null, reading: null });
  assert.deepEqual(lost[0], ['Red badge area', '–']);
  assert.equal(lost.length, 3);
});

test('badgeNumberText says what a badge shows', () => {
  assert.equal(badgeNumberText(7, { text: '7', score: 0.912 }), '7 (91% match)');
  assert.equal(badgeNumberText(128, { text: '128', score: 0.7 }), '128 (70% match)');
  // The confirmed number stands while a different reading waits for its second look.
  assert.equal(badgeNumberText(7, { text: '8', score: 0.8 }), '7');
  assert.equal(badgeNumberText(7, { text: '?', score: 0.4 }), '7');
  assert.equal(badgeNumberText(null, { text: '1?', score: 0.5 }), '1? (unclear)');
  assert.equal(badgeNumberText(null, { text: '99+', score: 0.8 }), '99+');
  assert.equal(badgeNumberText(null, { text: '', score: 0 }), 'none');
  assert.equal(badgeNumberText(null, null), 'none');
  assert.equal(badgeNumberText(undefined, undefined), 'none');
});

test('clock shows local time of day', () => {
  assert.equal(clock(new Date(2026, 11, 30, 14, 2, 9).getTime()), '14:02:09');
  assert.equal(clock(new Date(2026, 0, 1, 0, 0, 0).getTime()), '00:00:00');
});

test('checkInfoText', () => {
  const last = new Date(2026, 11, 30, 14, 2, 9).getTime();
  assert.equal(checkInfoText({ watching: true, lastCheckAt: last, nextCheckAt: last + 10_000 }, last + 2_500), 'Last check 14:02:09 · next in 8 s');
  assert.equal(checkInfoText({ watching: true, lastCheckAt: last, nextCheckAt: last + 10_000 }, last + 12_000), 'Last check 14:02:09 · next in 0 s');
  assert.equal(checkInfoText({ watching: true, lastCheckAt: last, nextCheckAt: null }, last), 'Last check 14:02:09');
  assert.equal(checkInfoText({ watching: true, lastCheckAt: null, nextCheckAt: null }, last), 'No check yet');
  assert.equal(checkInfoText({ watching: true, lastCheckAt: null, nextCheckAt: last + 1 }, last), 'No check yet · next in 1 s');
  assert.equal(checkInfoText({ watching: false, lastCheckAt: null, nextCheckAt: null }, last), 'Watching is paused');
  assert.equal(checkInfoText({ watching: false, lastCheckAt: last, nextCheckAt: null }, last), 'Watching is paused · last check 14:02:09');
});

test('streamInfoText', () => {
  assert.equal(streamInfoText(null), '');
  const stream = { kind: 'video', width: 1920, height: 1080, hidden: false, frames: 100, newFrames: 42 };
  assert.equal(streamInfoText(stream), 'Screen: video 1920×1080 · tab visible · 42 new frames since the last check');
  assert.equal(streamInfoText({ ...stream, hidden: true, newFrames: 0 }), 'Screen: video 1920×1080 · tab hidden · no new frames since the last check');
  assert.equal(streamInfoText({ ...stream, kind: 'img', frames: null, newFrames: null }), 'Screen: image 1920×1080 · tab visible');
  assert.equal(streamInfoText({ ...stream, kind: 'canvas', newFrames: null }), 'Screen: canvas 1920×1080 · tab visible');
});
