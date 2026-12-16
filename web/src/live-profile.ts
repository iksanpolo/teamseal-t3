export const defaultContract = { id: 'z:dc439d3565dbc4d830f224afd9886d20688493f0:teamseal', version: '0.1.0' } as const;
export type Contract = { id: string; version: string };

export function liveContract(id = defaultContract.id as string, version = defaultContract.version as string): Contract {
  if (!/^z:[a-f0-9]{40}:[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(id) || id.trim() !== id ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.test(version) || version.trim() !== version) {
    throw new Error('Invalid live contract configuration.');
  }
  return { id, version };
}

export function redactDid(input: unknown) {
  if (typeof input !== 'string' || input.length !== 48 || !/^did:t3n:[a-f0-9]{40}$/u.test(input)) throw new Error('Invalid Terminal 3 identity.');
  return `did:t3n:${input.slice(8, 12)}...${input.slice(-4)}`;
}

export function parseProfile(fields: { role: string; skills: string; offset: string; languages: string; contact: string }) {
  function field(value: string, maxBytes: number) {
    const trimmed = value.trim();
    if (!trimmed || /\p{Cc}/u.test(value) || new TextEncoder().encode(trimmed).length > maxBytes) throw new Error('Invalid profile field.');
    return trimmed;
  }
  function tags(value: string, maxItems: number) {
    const parts = value.split(',');
    if (parts.length > maxItems) throw new Error('Too many profile tags.');
    return parts.map(item => field(item, 64));
  }
  const offset = fields.offset.trim();
  const minutes = Number(offset);
  if (!/^-?\d{1,3}$/u.test(offset) || minutes < -720 || minutes > 840) throw new Error('Invalid UTC offset.');
  return {
    role: field(fields.role, 96), skills: tags(fields.skills, 32), timezone_minutes: minutes,
    languages: tags(fields.languages, 16), contact: field(fields.contact, 512),
  };
}

export type LiveProfile = ReturnType<typeof parseProfile>;

export function sealConfirmed(response: unknown) {
  return !!response && typeof response === 'object' && Object.keys(response).length === 1 &&
    Object.hasOwn(response, 'sealed') && (response as { sealed: unknown }).sealed === true;
}

export type WalletProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, listener: () => void): void;
};

export function walletAccount(result: unknown) {
  const account = Array.isArray(result) ? result[0] : undefined;
  if (typeof account !== 'string' || account.length !== 42 || !/^0x[a-f0-9]{40}$/iu.test(account)) throw new Error('No valid wallet account.');
  return account.toLowerCase();
}
