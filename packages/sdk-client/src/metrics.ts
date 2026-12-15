import { createHmac, createSecretKey, type KeyObject } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';

export type Mode = 'live' | 'simulation' | 'qa';

type Report = {
  mode: Mode;
  hashedUniqueDids: number;
  totalChecks: number;
  creditsConsumedBaseUnits: string | null;
  checksWithKnownCredits: number;
};

type CheckEvent = {
  mode: Mode;
  didHash: string;
  creditsBaseUnits: string | null;
};

function isCheckEvent(value: unknown, mode: Mode): value is CheckEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  return Object.keys(event).length === 3 &&
    event.mode === mode &&
    typeof event.didHash === 'string' && /^[0-9a-f]{64}$/.test(event.didHash) &&
    (event.creditsBaseUnits === null ||
      (typeof event.creditsBaseUnits === 'string' && /^(0|[1-9][0-9]*)$/.test(event.creditsBaseUnits)));
}

function parseCheckEvent(line: string, mode: Mode, lineNumber: number): CheckEvent {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    // JSON.parse errors can echo log content; do not expose it to callers.
    throw new Error(`Invalid ${mode} metrics log at line ${lineNumber}`);
  }
  if (!isCheckEvent(event, mode)) throw new Error(`Invalid ${mode} metrics log at line ${lineNumber}`);
  return event;
}

async function openLog(path: string, flags: number): Promise<FileHandle> {
  const file = await open(path, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)) {
      throw new Error('Metrics log must be a private regular file');
    }
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

export class Metrics {
  readonly #directory: string;
  readonly #key: KeyObject;

  /** Reuse the same secret for a directory to keep unique DID counts stable. */
  constructor(directory: string, key: Buffer) {
    if (!Buffer.isBuffer(key) || key.length < 32) throw new TypeError('Metrics key must be at least 32 bytes');
    this.#directory = directory;
    this.#key = createSecretKey(key);
  }

  /** Record a successful check, whether it matched or not. Use null for unverified credits. */
  async recordCheck(mode: Mode, did: string, creditsBaseUnits: bigint | null): Promise<void> {
    const path = this.#path(mode);
    if (typeof did !== 'string' || did.trim().length === 0) throw new TypeError('Invalid metrics DID');
    if (creditsBaseUnits !== null && (typeof creditsBaseUnits !== 'bigint' || creditsBaseUnits < 0n)) {
      throw new TypeError('Invalid metrics credits');
    }
    const didHash = createHmac('sha256', this.#key)
      .update(`teamseal:metrics:did:v1\0${mode}\0`)
      .update(did)
      .digest('hex');
    const event: CheckEvent = {
      mode,
      didHash,
      creditsBaseUnits: creditsBaseUnits === null ? null : creditsBaseUnits.toString(),
    };
    await mkdir(this.#directory, { recursive: true, mode: 0o700 });
    const file = await openLog(path, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND);
    try {
      await file.appendFile(`${JSON.stringify(event)}\n`, 'utf8');
    } finally {
      await file.close();
    }
  }

  async report(mode: Mode): Promise<Report> {
    const path = this.#path(mode);
    let file: FileHandle | undefined;
    try {
      file = await openLog(path, constants.O_RDONLY);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    let contents = '';
    if (file) {
      try {
        contents = await file.readFile('utf8');
      } finally {
        await file.close();
      }
    }

    const dids = new Set<string>();
    let credits = 0n;
    let checksWithKnownCredits = 0;
    const lines = contents.split('\n');
    if (lines.pop() !== '') throw new Error(`Invalid ${mode} metrics log at line ${lines.length + 1}`);
    for (const [index, line] of lines.entries()) {
      const event = parseCheckEvent(line, mode, index + 1);
      dids.add(event.didHash);
      if (event.creditsBaseUnits !== null) {
        credits += BigInt(event.creditsBaseUnits);
        checksWithKnownCredits++;
      }
    }
    const totalChecks = lines.length;
    return {
      mode,
      hashedUniqueDids: dids.size,
      totalChecks,
      creditsConsumedBaseUnits:
        totalChecks > 0 && checksWithKnownCredits === totalChecks ? credits.toString() : null,
      checksWithKnownCredits,
    };
  }

  #path(mode: Mode): string {
    if (mode !== 'live' && mode !== 'simulation' && mode !== 'qa') {
      throw new TypeError('Invalid metrics mode');
    }
    return join(this.#directory, `${mode}.jsonl`);
  }
}
