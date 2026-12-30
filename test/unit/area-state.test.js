import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIRM_DELAY_MS, settle } from '../../extension/core/area-state.js';

test('a change counts when the second look agrees with the first', () => {
  assert.equal(settle('idle', 'badge', 'badge'), 'badge');
  assert.equal(settle('badge', 'idle', 'idle'), 'idle');
  assert.equal(settle('idle', 'lost', 'lost'), 'lost');
  assert.equal(settle(undefined, 'idle', 'idle'), 'idle', 'the first check of an area');
});

test('a change that the second look does not confirm leaves the state as it was', () => {
  assert.equal(settle('idle', 'badge', 'idle'), 'idle');
  assert.equal(settle('idle', 'badge', 'lost'), 'idle');
  assert.equal(settle('badge', 'lost', 'idle'), 'badge');
  assert.equal(settle('badge', undefined, 'idle'), 'badge', 'the first look could not be read');
  assert.equal(settle(undefined, 'badge', 'idle'), undefined, 'nothing confirmed yet');
});

test('the second look comes about a second later', () => {
  assert.ok(CONFIRM_DELAY_MS >= 500 && CONFIRM_DELAY_MS <= 2000);
});
