import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIRM_DELAY_MS, sameLook, settle } from '../../extension/core/area-state.js';

const idle = { state: 'idle', number: null };
const lost = { state: 'lost', number: null };
const badge = (number = null) => ({ state: 'badge', number });

test('sameLook compares the state and, for a badge, its number', () => {
  assert.equal(sameLook(idle, { state: 'idle', number: null }), true);
  assert.equal(sameLook(idle, lost), false);
  assert.equal(sameLook(badge(3), badge(3)), true);
  assert.equal(sameLook(badge(3), badge(4)), false);
  assert.equal(sameLook(badge(3), badge()), false, 'a number that can no longer be read is a change');
  assert.equal(sameLook(badge(), badge()), true);
  assert.equal(sameLook(idle, undefined), false);
  assert.equal(sameLook(undefined, undefined), false);
  // Anything but a badge has no number worth comparing.
  assert.equal(sameLook(idle, { state: 'idle', number: 5 }), true);
});

test('a change counts when the second look agrees with the first', () => {
  assert.deepEqual(settle(idle, badge(1), badge(1)), badge(1));
  assert.deepEqual(settle(badge(1), idle, idle), idle);
  assert.deepEqual(settle(idle, lost, lost), lost);
  assert.deepEqual(settle(badge(1), badge(2), badge(2)), badge(2), 'the number went up');
  assert.deepEqual(settle(undefined, idle, idle), idle, 'the first check of an area');
});

test('a change that the second look does not confirm leaves things as they were', () => {
  assert.deepEqual(settle(idle, badge(1), idle), idle);
  assert.deepEqual(settle(idle, badge(1), lost), idle);
  assert.deepEqual(settle(badge(1), lost, idle), badge(1));
  assert.deepEqual(settle(badge(1), badge(7), badge(1)), badge(1), 'a digit misread once');
  assert.deepEqual(settle(badge(1), badge(2), badge(3)), badge(1), 'two looks that disagree');
  assert.deepEqual(settle(badge(1), undefined, idle), badge(1), 'the first look could not be read');
  assert.equal(settle(undefined, badge(1), idle), undefined, 'nothing confirmed yet');
});

test('the second look comes about a second later', () => {
  assert.ok(CONFIRM_DELAY_MS >= 500 && CONFIRM_DELAY_MS <= 2000);
});
