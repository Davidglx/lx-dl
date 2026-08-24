import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedText, matchdayDate, positiveInteger, validBearerSecret } from '../api/_lib/security.js';
import { parseSlipMatches } from '../api/_lib/slipAutopsy.js';

test('security validation accepts only bounded current matchdays', () => {
  assert.match(matchdayDate(), /^\d{4}-\d{2}-\d{2}$/);
  assert.throws(() => matchdayDate('2026-99-99'), /valid matchday/i);
  assert.throws(() => matchdayDate('2001-01-01'), /current and next/i);
});

test('security validation rejects oversized and malformed identifiers', () => {
  assert.equal(boundedText(' Arsenal ', 'Club', { min: 3, max: 80 }), 'Arsenal');
  assert.throws(() => boundedText('x'.repeat(81), 'Club', { max: 80 }), /invalid/i);
  assert.equal(positiveInteger('42'), 42);
  assert.throws(() => positiveInteger('../42'), /invalid/i);
});

test('cron bearer comparison requires a strong exact secret', () => {
  const secret = 'a'.repeat(32);
  assert.equal(validBearerSecret({ headers: { authorization: `Bearer ${secret}` } }, secret), true);
  assert.equal(validBearerSecret({ headers: { authorization: 'Bearer wrong' } }, secret), false);
  assert.equal(validBearerSecret({ headers: { authorization: 'Bearer short' } }, 'short'), false);
});

test('slip input has a hard payload ceiling', () => {
  assert.throws(() => parseSlipMatches('x'.repeat(3001)), /3,000 characters/i);
});
