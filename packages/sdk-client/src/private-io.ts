import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

export class UsageError extends Error {}

export async function readDidLines(source: { file: string } | { stdin: true },
  count: number | { min: number; max: number }): Promise<string[]> {
  const maxDidBytes = typeof count === 'number' ? 256 : count.max * 50; // 48-byte DID plus CRLF
  let input: Buffer;
  if ('file' in source) {
    const file = await open(source.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      .catch(() => { throw new UsageError('DID input must be an owned private regular file'); });
    try {
      const stat = await file.stat();
      if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()) {
        throw new UsageError('DID input must be an owned private regular file');
      }
      // Read at most maxDidBytes + 1 even if the file grows while open.
      const chunks: Buffer[] = [];
      let remaining = maxDidBytes + 1;
      while (remaining > 0) {
        const buffer = Buffer.alloc(remaining);
        const { bytesRead } = await file.read(buffer);
        if (!bytesRead) break;
        chunks.push(buffer.subarray(0, bytesRead));
        remaining -= bytesRead;
      }
      input = Buffer.concat(chunks);
    } finally {
      await file.close();
    }
  } else {
    if (process.stdin.isTTY) throw new UsageError('Pipe or redirect DID input; do not type it into a shared terminal');
    let length = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      length += chunk.length;
      if (length > maxDidBytes) throw new UsageError('DID input exceeds size limit');
      chunks.push(chunk);
    }
    input = Buffer.concat(chunks);
  }
  if (input.length > maxDidBytes) throw new UsageError('DID input exceeds size limit');
  const lines = input.toString('utf8').replace(/\r?\n$/, '').split(/\r?\n/);
  if (typeof count === 'number') {
    if (lines.length !== count) throw new UsageError(`Expected ${count} DID${count === 1 ? '' : 's'}, one per line`);
  } else if (lines.length < count.min || lines.length > count.max || lines.includes('')) {
    throw new UsageError(`Expected ${count.min}–${count.max} DIDs, one per line`);
  }
  return lines;
}

/** Reserve a new private file before executing the reveal; never write to stdout. */
export async function writePrivateResult(path: string, run: () => Promise<unknown>): Promise<void> {
  const file = await open(path, 'wx', 0o600)
    .catch(() => { throw new UsageError('Reveal output requires a new private file'); });
  try {
    const result = await run();
    await file.writeFile(`${JSON.stringify(result)}\n`, 'utf8');
  } finally {
    await file.close();
  }
}
