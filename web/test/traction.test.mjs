import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLiveSnapshot } from '../src/traction.ts';

const report = { mode: 'live', snapshotUtc: '2026-12-15T12:00:00.000Z', hashedUniqueDids: 2, totalChecks: 3, creditsConsumedBaseUnits: '900719925474099312345', checksWithKnownCredits: 3 };

test('live adapter preserves exact base units and whitelists public aggregates', () => {
  assert.deepEqual(parseLiveSnapshot({ ...report, didHashes: ['private'] }), report);
});

test('non-live reports and malformed aggregates cannot appear as live', () => {
  for (const patch of [{ mode: 'qa' }, { snapshotUtc: '2026-02-30T12:00:00Z' }, { snapshotUtc: 'now' }, { hashedUniqueDids: 4 }, { totalChecks: -1 }, { checksWithKnownCredits: 4 }, { creditsConsumedBaseUnits: 10 }]) {
    assert.throws(() => parseLiveSnapshot({ ...report, ...patch }));
  }
});

test('rejects impossible live aggregates', () => {
  const cases = [
    ['credit total with zero checks', { hashedUniqueDids: 0, totalChecks: 0, checksWithKnownCredits: 0, creditsConsumedBaseUnits: '7' }],
    ['positive checks without a unique DID', { hashedUniqueDids: 0 }],
    ['credit total with partial coverage', { checksWithKnownCredits: 1 }],
    ['missing credit total with nonempty full coverage', { creditsConsumedBaseUnits: null }],
  ];
  for (const [label, patch] of cases) {
    assert.throws(() => parseLiveSnapshot({ ...report, ...patch }), /Inconsistent aggregates/, label);
  }
});

test('accepts empty and partially covered snapshots without credit totals, and verified zero credits', () => {
  for (const patch of [
    { hashedUniqueDids: 0, totalChecks: 0, checksWithKnownCredits: 0, creditsConsumedBaseUnits: null },
    { checksWithKnownCredits: 1, creditsConsumedBaseUnits: null },
    { creditsConsumedBaseUnits: '0' },
  ]) {
    const snapshot = { ...report, ...patch };
    assert.deepEqual(parseLiveSnapshot(snapshot), snapshot);
  }
});
