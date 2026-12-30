import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AREAS, DEFAULT_INTERVAL, DEFAULT_SENSITIVITY, MAX_INTERVAL, MAX_SENSITIVITY, MIN_INTERVAL, MIN_SENSITIVITY, areaName, clampInterval,
  clampSensitivity, normalizeSettings,
} from '../../extension/core/settings.js';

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

test('clampSensitivity keeps whole steps within the limits', () => {
  assert.equal(clampSensitivity(5), 5);
  assert.equal(clampSensitivity('8'), 8);
  assert.equal(clampSensitivity(6.4), 6);
  assert.equal(clampSensitivity(0), MIN_SENSITIVITY);
  assert.equal(clampSensitivity(99), MAX_SENSITIVITY);
  assert.equal(clampSensitivity('abc'), DEFAULT_SENSITIVITY);
  assert.equal(clampSensitivity(undefined), DEFAULT_SENSITIVITY);
});

test('normalizeSettings fills in defaults', () => {
  const defaults = {
    watching: true,
    intervalSeconds: DEFAULT_INTERVAL,
    sensitivity: DEFAULT_SENSITIVITY,
    followDock: true,
    enabled: { teams: true, outlook: true },
  };
  assert.deepEqual(normalizeSettings(null), defaults);
  assert.deepEqual(normalizeSettings(undefined), defaults);
  assert.deepEqual(normalizeSettings({}), defaults);
});

test('normalizeSettings keeps valid values and repairs the rest', () => {
  assert.deepEqual(normalizeSettings({ watching: false, intervalSeconds: 30, sensitivity: 8, followDock: false, enabled: { teams: false } }), {
    watching: false,
    intervalSeconds: 30,
    sensitivity: 8,
    followDock: false,
    enabled: { teams: false, outlook: true },
  });
  assert.deepEqual(normalizeSettings({ intervalSeconds: 1, sensitivity: 40, enabled: { unknown: false }, extra: 1 }), {
    watching: true,
    intervalSeconds: MIN_INTERVAL,
    sensitivity: MAX_SENSITIVITY,
    followDock: true,
    enabled: { teams: true, outlook: true },
  });
});
