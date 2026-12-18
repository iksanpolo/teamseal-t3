import { redactDid, sealConfirmed, walletAccount, type Contract, type LiveProfile, type WalletProvider } from './live-profile.ts';

export type LiveSession = { redactedDid: string; seal(profile: LiveProfile): Promise<void> };

export async function openWalletSession(provider: WalletProvider, account: string, contract: Contract, isCurrent: () => boolean): Promise<LiveSession> {
  const sdk = await import('@terminal3/t3n-sdk');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const sameOrigin = import.meta.env.VITE_TEAMSEAL_TESTNET_SAME_ORIGIN === 'true';
  const baseUrl = sameOrigin
    ? location.origin
    : 'https://cn-api.sg.testnet.t3n.terminal3.io';
  const wasmComponent = await sdk.loadWasmComponent({ logger: quiet });
  async function requireCurrentAccount() {
    if (!isCurrent() || walletAccount(await provider.request({ method: 'eth_accounts' })) !== account || !isCurrent()) throw new Error('Wallet account changed.');
  }
  const sign = sdk.metamask_sign(account, quiet);
  const trustAnchor = await sdk.fetchTrustedManifest('testnet', { baseUrl });
  const client = new sdk.T3nClient({
    baseUrl, trustAnchor, wasmComponent, logger: quiet,
    handlers: { EthSign: async challenge => {
      await requireCurrentAccount();
      return sign(challenge);
    } },
  });
  await requireCurrentAccount();
  const handshake = await client.handshake();
  await requireCurrentAccount();
  const identity = sameOrigin && handshake.authenticated && handshake.did
    ? handshake.did
    : await client.authenticate(sdk.createEthAuthInput(account));
  await requireCurrentAccount();
  const redactedDid = redactDid(identity.value);
  return {
    redactedDid,
    async seal(input) {
      await requireCurrentAccount();
      const response = await client.executeAndDecode({
        contract_id: contract.id, contract_version: contract.version, function_name: 'seal-profile', input,
      });
      if (!sealConfirmed(response)) throw new Error('Unexpected seal confirmation.');
      await requireCurrentAccount();
    },
  };
}
