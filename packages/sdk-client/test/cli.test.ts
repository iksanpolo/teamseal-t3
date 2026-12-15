import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Metrics } from '../src/metrics.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const clientUrl = new URL('../src/client.js', import.meta.url).href;
const dataModule = (content: string) => `data:text/javascript,${encodeURIComponent(content)}`;
const fixtureClient = (stub: string) => dataModule(`import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === './client.js' && context.parentURL?.endsWith('/src/cli.js'))
      return { url: ${JSON.stringify(dataModule(stub))}, shortCircuit: true };
    return nextResolve(specifier, context);
  } });`);
const contractId = `z:${'f'.repeat(40)}:teamseal`;
const contractEnv = { TEAMSEAL_CONTRACT_ID: contractId, TEAMSEAL_CONTRACT_VERSION: '0.1.0' };

test('export-proof requires an explicit directory and publishes only live aggregates and public metadata', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-proof-'));
  try {
    const metrics = new Metrics(dir, Buffer.from(fixtureEnv.TEAMSEAL_METRICS_KEY_HEX, 'hex'));
    await metrics.recordCheck('live', peer, 9007199254740993123n);
    await metrics.recordCheck('qa', peer, 1n);
    await metrics.recordCheck('simulation', peer, 1n);
    const env = { ...fixtureEnv, ...contractEnv, AGENT_API_KEY: 'not-for-export' };
    const run = (extraEnv = {}) => spawnSync(process.execPath, [cli, 'export-proof'],
      { cwd: dir, env: { ...env, ...extraEnv }, encoding: 'utf8' });
    const denied = run();
    assert.notEqual(denied.status, 0);
    assert.match(denied.stderr, /TEAMSEAL_METRICS_DIR/);
    assert.equal(denied.stdout, '');
    const result = run({ TEAMSEAL_METRICS_DIR: dir });
    assert.equal(result.status, 0, result.stderr);
    const proof = JSON.parse(result.stdout);
    assert.equal(new Date(proof.snapshotUtc).toISOString(), proof.snapshotUtc);
    assert.deepEqual({ ...proof, snapshotUtc: undefined }, { snapshotUtc: undefined, mode: 'live',
      hashedUniqueDids: 1, totalChecks: 1, creditsConsumedBaseUnits: '9007199254740993123',
      checksWithKnownCredits: 1, contractId, version: '0.1.0' });
    for (const secret of [peer, env.AGENT_API_KEY, fixtureEnv.TEAMSEAL_METRICS_KEY_HEX]) {
      assert.ok(!result.stdout.includes(secret));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('mandate-summary is available without signer or metrics credentials', () => {
  const result = spawnSync(process.execPath, [cli, 'mandate-summary'], {
    env: { PATH: process.env.PATH, ...contractEnv }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.grant.contract_id, contractId);
  assert.equal(summary.grant.function, 'check-match');
  assert.deepEqual(summary.grant.scopes, []);
  assert.deepEqual(summary.grant.allowed_hosts, []);
});
test('offline samples do not increment the public live snapshot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-cli-'));
  try {
    const env = { PATH: process.env.PATH, TEAMSEAL_METRICS_DIR: dir, TEAMSEAL_METRICS_KEY_HEX: 'ab'.repeat(32) };
    const run = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' }));
    run('sample', 'simulation');
    run('sample', 'qa');
    assert.equal(run('metrics', 'simulation').creditsConsumedBaseUnits, '1000000');
    assert.equal(run('metrics', 'qa').totalChecks, 1);
    const live = run('snapshot-live');
    assert.deepEqual({ ...live, snapshotUtc: undefined }, { snapshotUtc: undefined, mode: 'live',
      hashedUniqueDids: 0, totalChecks: 0, creditsConsumedBaseUnits: null, checksWithKnownCredits: 0 });
    assert.ok(Number.isFinite(Date.parse(live.snapshotUtc)));
    const denied = spawnSync(process.execPath, [cli, 'sample', 'live'], { env });
    assert.notEqual(denied.status, 0);
    assert.equal(run('metrics', 'live').totalChecks, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const peer = `did:t3n:${'e'.repeat(40)}`;
const fixtureEnv = { PATH: process.env.PATH, TEAMSEAL_METRICS_KEY_HEX: 'ab'.repeat(32) };

test('live publisher refuses implicit metrics directory even with a default journal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-cli-'));
  try {
    const result = spawnSync(process.execPath, [cli, 'snapshot-live'], { env: fixtureEnv, cwd: dir, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /TEAMSEAL_METRICS_DIR/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CLI accepts a DID from stdin or a private file without requiring DID arguments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-cli-'));
  try {
    const path = join(dir, 'dids');
    await writeFile(path, `${peer}\n`, { mode: 0o600 });
    const run = (args: string[], input?: string) => spawnSync(process.execPath,
      [cli, 'live', 'reveal', ...args], { env: fixtureEnv, input, encoding: 'utf8' });
    for (const result of [run(['true', '--dids-stdin'], `${peer}\n`), run(['true', '--dids-file', path])]) {
      assert.match(result.stderr, /Set TEAMSEAL_CONTRACT_ID/);
      assert.equal(result.stdout, '');
      assert.ok(!result.stderr.includes(peer));
    }
    const extra = run(['true', '--dids-stdin'], `${peer}\n${peer}\n`);
    assert.match(extra.stderr, /Expected 1 DID/);
    const link = join(dir, 'link');
    await symlink(path, link);
    assert.match(run(['true', '--dids-file', link]).stderr, /private regular file/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check-batch reads stdin and private files, emits only ranked indices, and records each QA check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-cli-batch-'));
  try {
    const member = `did:t3n:${'a'.repeat(40)}`;
    const secondPeer = `did:t3n:${'b'.repeat(40)}`;
    const contents = `${member}\r\n${peer}\r\n${secondPeer}\r\n`;
    const path = join(dir, 'batch.dids');
    await writeFile(path, contents, { mode: 0o600 });
    const preload = fixtureClient(`
      import { checkBatch as realBatch } from ${JSON.stringify(clientUrl)};
      export * from ${JSON.stringify(clientUrl)};
      export function checkBatch(config, key, member, peers, ledger, options) {
        if (member !== ${JSON.stringify(member)} || peers.length !== 2 || options.mode !== 'qa') throw new Error();
        return realBatch(config, key, member, peers, ledger, { ...options, send: async ({ request }) =>
          request.input.peer_did === ${JSON.stringify(peer)} ? { score: 30, matched: false } : { score: 90, matched: true } });
      }
    `);
    const env = { ...fixtureEnv, ...contractEnv, TEAMSEAL_METRICS_DIR: dir, AGENT_API_KEY: 'fixture-key' };
    const run = (flags: string[], input?: string) => spawnSync(process.execPath,
      ['--import', preload, cli, 'check-batch', ...flags], { env, input, encoding: 'utf8' });
    const expected = [{ peerIndex: 2, score: 90, matched: true }, { peerIndex: 1, score: 30, matched: false }];
    for (const result of [run(['--metrics-mode', 'qa', '--dids-stdin'], contents),
      run(['--metrics-mode', 'qa', '--dids-file', path])]) {
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), expected);
    }
    const denied = run(['--dids-file', path]);
    assert.notEqual(denied.status, 0);
    assert.match(denied.stderr, /--metrics-mode/);
    assert.equal(denied.stdout, '');
    const metrics = new Metrics(dir, Buffer.from(fixtureEnv.TEAMSEAL_METRICS_KEY_HEX, 'hex'));
    assert.equal((await metrics.report('qa')).totalChecks, 4);
    assert.equal((await metrics.report('live')).totalChecks, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CLI writes a successful fixture reveal to a new 0600 file without stdout', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-cli-'));
  try {
    const path = join(dir, 'result.json');
    const response = { revealed: true, contact: 'fixture@example.test' };
    const stub = `
      export * from ${JSON.stringify(clientUrl)};
      export const testnetUrl = () => 'https://example.test';
      export const did = value => value;
      export const connectOwner = async () => ({ client: {} });
      export const directCall = async (_, __, fn, input) => {
        if (fn !== 'mutual-reveal' || input.peer_did !== ${JSON.stringify(peer)} || input.consent !== true) throw new Error();
        return ${JSON.stringify(response)};
      };
    `;
    const preload = fixtureClient(stub);
    const run = () => spawnSync(process.execPath,
      ['--import', preload, cli, 'live', 'reveal', 'true', '--dids-stdin', '--output', path], {
        input: `${peer}\n`, encoding: 'utf8', env: { ...fixtureEnv, T3N_API_KEY: 'fixture',
          TEAMSEAL_CONTRACT_ID: `z:${'f'.repeat(40)}:teamseal`, TEAMSEAL_CONTRACT_VERSION: '0.1.0' },
      });
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), response);
    const duplicate = run();
    assert.notEqual(duplicate.status, 0);
    assert.equal(duplicate.stdout, '');
    assert.match(duplicate.stderr, /new private file/);
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), response);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
