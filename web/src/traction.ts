export type LiveSnapshot = {
  mode: 'live'; snapshotUtc: string; hashedUniqueDids: number; totalChecks: number;
  creditsConsumedBaseUnits: string | null; checksWithKnownCredits: number;
};

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid count.');
  return value;
}

export function parseLiveSnapshot(input: unknown): LiveSnapshot {
  if (!input || typeof input !== 'object') throw new Error('Missing snapshot.');
  const { mode, snapshotUtc, creditsConsumedBaseUnits } = input as Record<string, unknown>;
  if (mode !== 'live' || typeof snapshotUtc !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(snapshotUtc)) throw new Error('Expected a live UTC snapshot.');
  const instant = new Date(snapshotUtc);
  const canonical = snapshotUtc.includes('.') ? snapshotUtc : `${snapshotUtc.slice(0, -1)}.000Z`;
  if (!Number.isFinite(instant.valueOf()) || instant.toISOString() !== canonical) throw new Error('Invalid UTC timestamp.');
  const data = input as Record<string, unknown>;
  const hashedUniqueDids = count(data.hashedUniqueDids);
  const totalChecks = count(data.totalChecks);
  const checksWithKnownCredits = count(data.checksWithKnownCredits);
  const hasCompleteCoverage = totalChecks > 0 && checksWithKnownCredits === totalChecks;
  if (
    hashedUniqueDids > totalChecks || (totalChecks > 0 && hashedUniqueDids === 0) ||
    checksWithKnownCredits > totalChecks ||
    (creditsConsumedBaseUnits !== null) !== hasCompleteCoverage ||
    (creditsConsumedBaseUnits !== null && (typeof creditsConsumedBaseUnits !== 'string' || !/^(0|[1-9]\d{0,99})$/.test(creditsConsumedBaseUnits)))
  ) throw new Error('Inconsistent aggregates.');
  return { mode, snapshotUtc, hashedUniqueDids, totalChecks, creditsConsumedBaseUnits, checksWithKnownCredits };
}
