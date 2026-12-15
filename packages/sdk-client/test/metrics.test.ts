import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { appendFile, chmod, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Metrics, type Mode } from '../src/metrics.js';

const key = Buffer.alloc(32, 7);
const alice = 'did:example:alice';
const bob = 'did:example:bob';

async function directoryFor(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'teamseal-metrics-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('counts each successful check and sums exact credits across instances', async (t) => {
  const directory = await directoryFor(t);
  const metrics = new Metrics(directory, key);
  await metrics.recordCheck('live', alice, 9007199254740993n);
  await metrics.recordCheck('live', alice, 1n);
  await metrics.recordCheck('live', bob, 0n);

  assert.deepEqual(await new Metrics(directory, key).report('live'), {
    mode: 'live',
    hashedUniqueDids: 2,
    totalChecks: 3,
    creditsConsumedBaseUnits: '9007199254740994',
    checksWithKnownCredits: 3,
  });
});

test('reports no credit total without a recorded observation', async (t) => {
  const directory = await directoryFor(t);
  assert.deepEqual(await new Metrics(directory, key).report('simulation'), {
    mode: 'simulation',
    hashedUniqueDids: 0,
    totalChecks: 0,
    creditsConsumedBaseUnits: null,
    checksWithKnownCredits: 0,
  });
});

test('withholds a partial credit total while counting verified zero', async (t) => {
  const directory = await directoryFor(t);
  const metrics = new Metrics(directory, key);
  await metrics.recordCheck('live', alice, 0n);
  assert.equal((await metrics.report('live')).creditsConsumedBaseUnits, '0');
  await metrics.recordCheck('live', bob, null);

  assert.deepEqual(await metrics.report('live'), {
    mode: 'live',
    hashedUniqueDids: 2,
    totalChecks: 2,
    creditsConsumedBaseUnits: null,
    checksWithKnownCredits: 1,
  });
});

test('stores only keyed pseudonyms, with a different domain and report for each mode', async (t) => {
  const directory = await directoryFor(t);
  const metrics = new Metrics(directory, key);
  const modes = ['live', 'simulation', 'qa'] as const;
  const hashes = new Set<string>();
  for (const [index, mode] of modes.entries()) {
    await metrics.recordCheck(mode, alice, BigInt(index));
    const log = await readFile(join(directory, `${mode}.jsonl`), 'utf8');
    assert.ok(!log.includes(alice));
    const didHash = createHmac('sha256', key)
      .update(`teamseal:metrics:did:v1\0${mode}\0`)
      .update(alice)
      .digest('hex');
    assert.deepEqual(JSON.parse(log), { mode, didHash, creditsBaseUnits: String(index) });
    hashes.add(didHash);
  }
  assert.equal(hashes.size, modes.length);
  assert.deepEqual((await readdir(directory)).sort(), ['live.jsonl', 'qa.jsonl', 'simulation.jsonl']);
  for (const [index, mode] of modes.entries()) {
    assert.deepEqual(await metrics.report(mode), {
      mode,
      hashedUniqueDids: 1,
      totalChecks: 1,
      creditsConsumedBaseUnits: String(index),
      checksWithKnownCredits: 1,
    });
  }
});

test('rejects a metrics key shorter than 32 bytes', async (t) => {
  const directory = await directoryFor(t);
  assert.throws(() => new Metrics(directory, Buffer.alloc(31)), /at least 32 bytes/);
});

test('rejects invalid events before they reach disk', async (t) => {
  const directory = await directoryFor(t);
  const metrics = new Metrics(directory, key);
  await assert.rejects(metrics.recordCheck('../live' as Mode, alice, 1n), /Invalid metrics mode/);
  await assert.rejects(metrics.report('../live' as Mode), /Invalid metrics mode/);
  await assert.rejects(metrics.recordCheck('live', '', 1n), /Invalid metrics DID/);
  await assert.rejects(metrics.recordCheck('live', alice, -1n), /Invalid metrics credits/);
  await assert.rejects(metrics.recordCheck('live', alice, 1 as unknown as bigint), /Invalid metrics credits/);
  assert.deepEqual(await readdir(directory), []);
});

test('fails closed for malformed log rows without leaking row contents', async (t) => {
  const valid = { mode: 'live', didHash: 'a'.repeat(64), creditsBaseUnits: '2' };
  const badRows = [
    `${alice}\n`,
    '\n',
    'null\n',
    `${JSON.stringify({ ...valid, didHash: alice })}\n`,
    `${JSON.stringify({ ...valid, did: alice })}\n`,
    `${JSON.stringify({ ...valid, creditsBaseUnits: '0xA' })}\n`,
    `${JSON.stringify({ ...valid, creditsBaseUnits: '-1' })}\n`,
    `${JSON.stringify({ ...valid, mode: 'qa' })}\n`,
    JSON.stringify(valid), // An interrupted append may leave a row without its delimiter.
  ];
  for (const row of badRows) {
    const directory = await directoryFor(t);
    const metrics = new Metrics(directory, key);
    await metrics.recordCheck('live', bob, 4n);
    await appendFile(join(directory, 'live.jsonl'), row);
    await assert.rejects(metrics.report('live'), { message: 'Invalid live metrics log at line 2' });
  }
});

test('creates private logs and rejects insecure existing log files', { skip: process.platform === 'win32' }, async (t) => {
  const directory = join(await directoryFor(t), 'metrics');
  const metrics = new Metrics(directory, key);
  await metrics.recordCheck('live', alice, 1n);
  const path = join(directory, 'live.jsonl');
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  await chmod(path, 0o644);
  await assert.rejects(metrics.report('live'), /private regular file/);
  await assert.rejects(metrics.recordCheck('live', alice, 1n), /private regular file/);
});

test('does not read or append through a log symlink', { skip: process.platform === 'win32' }, async (t) => {
  const directory = await directoryFor(t);
  const target = join(directory, 'unrelated-file');
  await writeFile(target, 'untouched\n', { mode: 0o600 });
  await symlink(target, join(directory, 'live.jsonl'));
  const metrics = new Metrics(directory, key);
  await assert.rejects(metrics.report('live'), { code: 'ELOOP' });
  await assert.rejects(metrics.recordCheck('live', alice, 1n), { code: 'ELOOP' });
  assert.equal(await readFile(target, 'utf8'), 'untouched\n');
});
