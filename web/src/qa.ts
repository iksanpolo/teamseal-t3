export type Traction = {
  snapshotUtc: string; hashedUniqueDids: number; totalMatchChecks: number; creditsConsumed: number;
};
export type BatchResult = {
  ranked: { did: string; score: number; line: number }[];
  skipped: { line: number; reason: string }[];
};

export async function qaFingerprint(did: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(did));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}

function requireQaDid(value: string) {
  if (!/^did:example:[a-zA-Z0-9._-]{1,80}$/.test(value)) throw new Error('Use a synthetic DID such as did:example:builder.');
}

export function createQaClient(clock = () => new Date()) {
  type Profile = { credits: number; grant: boolean; revision: number };
  const profiles = new Map<string, Profile>();
  let active: { did: string; record: Profile } | null = null;
  let totalMatchChecks = 0;
  let snapshotUtc = clock().toISOString();

  function requireGrant() {
    if (!active) throw new Error('Seal a QA profile first.');
    if (!active.record.grant) throw new Error('The QA grant is revoked.');
    return active;
  }

  function check(did: string) {
    const { did: ownDid, record } = requireGrant();
    requireQaDid(did);
    if (did === ownDid) throw new Error('Choose a different DID.');
    if (!record.credits) throw new Error('No QA credits remaining for this profile.');
    // Repeatable fixture score, not a claim of compatibility or a contract response.
    let hash = 2166136261;
    for (const ch of `${ownDid}\0${did}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    record.credits--;
    totalMatchChecks++;
    snapshotUtc = clock().toISOString();
    return (hash >>> 0) % 101;
  }

  return {
    get profile() { return { did: active?.did ?? null, credits: active?.record.credits ?? 0 }; },
    get revision() { return active?.record.revision ?? 0; },
    get mandate() {
      return {
        status: !active ? 'not-issued' : active.record.grant ? 'active' : 'revoked',
        functions: ['check-match'], profilePaths: [], egressHosts: [],
      } as const;
    },
    async seal(did: string) {
      requireQaDid(did);
      const key = await qaFingerprint(did);
      const record = profiles.get(key) ?? { credits: 3, grant: true, revision: 0 };
      record.revision++;
      profiles.set(key, record);
      active = { did, record };
      snapshotUtc = clock().toISOString();
    },
    reseal() {
      if (!active) throw new Error('Seal a QA profile first.');
      // A reseal does not allocate credits or issue another grant.
      active.record.revision++;
      snapshotUtc = clock().toISOString();
    },
    revoke() { requireGrant().record.grant = false; },
    enableGrant() {
      if (!active) throw new Error('Seal a QA profile first.');
      active.record.grant = true;
    },
    match(did: string) {
      check(did);
      return 'Check recorded in QA; no real match score was computed.';
    },
    batch(value: string): BatchResult {
      requireGrant();
      const lines = value.split(/\r\n|\n|\r/).map((did, i) => ({ did: did.trim(), line: i + 1 })).filter(row => row.did);
      if (!lines.length || lines.length > 20) throw new Error('Enter 1–20 synthetic DIDs, one per line.');
      const seen = new Set<string>();
      const ranked: BatchResult['ranked'] = [];
      const skipped: BatchResult['skipped'] = [];
      for (const { did, line } of lines) {
        if (seen.has(did)) { skipped.push({ line, reason: 'Duplicate in this batch.' }); continue; }
        seen.add(did);
        try { ranked.push({ did, line, score: check(did) }); }
        catch (error) { skipped.push({ line, reason: (error as Error).message }); }
      }
      ranked.sort((a, b) => b.score - a.score || a.line - b.line);
      return { ranked, skipped };
    },
    snapshot(): Traction & { source: 'qa' } {
      return { source: 'qa', snapshotUtc, hashedUniqueDids: profiles.size, totalMatchChecks, creditsConsumed: totalMatchChecks };
    },
  };
}
