import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AREAS, DEFAULT_INTERVAL, MAX_INTERVAL, MIN_INTERVAL, areaName, clampInterval, normalizeSettings } from '../../extension/core/settings.js';

test('the two watched areas', () => {
  assert.deepEqual(AREAS.map((area) => area.id), ['teams', 'outlook']);
  assert.equal(areaName('teams'), 'Teams');
  assert.equal(areaName('outlook'), 'Outlook');
  assert.equal(areaName('other'), 'other');
});

test('clampInterval keeps whole seconds within the limits', () => {
  assert.equal(clampInterval(10), 10);
  assert.equal(clampInterval('45'), 45);
  assert.equal(clampInterval(7.6), 8);
  assert.equal(clampInterval(0), MIN_INTERVAL);
  assert.equal(clampInterval(-5), MIN_INTERVAL);
  assert.equal(clampInterval(100000), MAX_INTERVAL);
  assert.equal(clampInterval('abc'), DEFAULT_INTERVAL);
  assert.equal(clampInterval(undefined), DEFAULT_INTERVAL);
  assert.equal(clampInterval(''), MIN_INTERVAL);
});

test('normalizeSettings fills in defaults', () => {
  const defaults = { watching: true, intervalSeconds: DEFAULT_INTERVAL, enabled: { teams: true, outlook: true } };
  assert.deepEqual(normalizeSettings(null), defaults);
  assert.deepEqual(normalizeSettings(undefined), defaults);
  assert.deepEqual(normalizeSettings({}), defaults);
});

test('normalizeSettings keeps valid values and repairs the rest', () => {
  assert.deepEqual(normalizeSettings({ watching: false, intervalSeconds: 30, enabled: { teams: false } }), {
    watching: false,
    intervalSeconds: 30,
    enabled: { teams: false, outlook: true },
  });
  assert.deepEqual(normalizeSettings({ intervalSeconds: 1, enabled: { unknown: false }, extra: 1 }), {
    watching: true,
    intervalSeconds: MIN_INTERVAL,
    enabled: { teams: true, outlook: true },
  });
});
