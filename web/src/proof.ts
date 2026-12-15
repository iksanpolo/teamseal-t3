import type { Traction } from './qa.ts';
import { parseLiveSnapshot } from './traction.ts';

const schema = 'teamseal.jury-proof.v1';

export function liveProof(input: unknown, exportedAt = new Date()) {
  return {
    schema, mode: 'live', evidence: 'configured-live-source', exportedAtUtc: exportedAt.toISOString(),
    snapshot: parseLiveSnapshot(input),
  } as const;
}

export function qaProof({ snapshotUtc, hashedUniqueDids, totalMatchChecks, creditsConsumed }: Traction & { source: 'qa' }, exportedAt = new Date()) {
  return {
    schema, mode: 'qa', evidence: 'demo-not-grant-traction', exportedAtUtc: exportedAt.toISOString(),
    snapshot: { source: 'qa', snapshotUtc, hashedUniqueDids, totalMatchChecks, demoCreditsConsumed: creditsConsumed },
  } as const;
}

export function downloadProof(proof: ReturnType<typeof liveProof> | ReturnType<typeof qaProof>) {
  const payload = new Blob([`${JSON.stringify(proof, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(payload);
  const link = document.createElement('a');
  link.href = url;
  link.download = `teamseal-jury-${proof.mode}-${proof.exportedAtUtc.replaceAll(':', '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
