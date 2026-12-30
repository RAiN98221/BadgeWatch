import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaStatus, checkInfoText, clock, streamInfoText } from '../../extension/core/status.js';

const area = { box: { x: 0, y: 0, w: 80, h: 80 } };
const good = { area, enabled: true, watching: true, check: { tabProblem: null }, latest: { live: 'data:image/png;base64,AAAA' } };
const label = (overrides) => areaStatus({ ...good, ...overrides }).label;

test('areaStatus: the normal states', () => {
  assert.deepEqual(areaStatus(good), { key: 'idle', label: 'Live' });
  assert.deepEqual(areaStatus({ ...good, latest: undefined }), { key: 'none', label: 'Waiting' });
  assert.deepEqual(areaStatus({ ...good, area: undefined }), { key: 'none', label: 'Not marked' });
  assert.deepEqual(areaStatus({ ...good, watching: false }), { key: 'none', label: 'Paused' });
  assert.deepEqual(areaStatus({ ...good, enabled: false }), { key: 'none', label: 'Off' });
});

test('areaStatus: what wins when several things apply', () => {
  const broken = { check: { tabProblem: 'missing' }, latest: { problem: 'no-stream' } };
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
