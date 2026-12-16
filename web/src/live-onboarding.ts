import { checkUrl, createBuilderCode, telegramInvite } from './card.ts';
import { defaultContract, liveContract, parseProfile, walletAccount, type WalletProvider } from './live-profile.ts';
import type { LiveSession } from './live-wallet.ts';

export function startLiveOnboarding() {
  const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const form = element<HTMLFormElement>('live-seal-form');
  const fields = element<HTMLFieldSetElement>('live-seal-fields');
  const connect = element<HTMLButtonElement>('connect-live');
  const status = element('wallet-status');
  const sealStatus = element('live-seal-status');
  const get = (id: string) => element<HTMLInputElement>(`live-${id}`).value;
  const connectedWallet = () => (window as Window & { ethereum?: WalletProvider }).ethereum;
  let session: LiveSession | null = null;
  let observedProvider: WalletProvider | undefined;
  let attempt = 0;
  let busy = false;
  let ready = false;

  const telegram = element<HTMLAnchorElement>('onboarding-telegram');
  telegram.href = telegramInvite(checkUrl(location.href, createBuilderCode())).href;
  telegram.hidden = false;
  const cliDetails = element<HTMLDetailsElement>('live-cli');
  const openCliFallback = () => { cliDetails.open = true; };
  element<HTMLAnchorElement>('cli-fallback').addEventListener('click', openCliFallback);
  const copyCli = document.getElementById('copy-cli') as HTMLButtonElement | null;
  const cliCommands = document.getElementById('cli-commands');
  const cliCopyStatus = document.getElementById('cli-copy-status');
  copyCli?.addEventListener('click', async () => {
    const text = cliCommands?.textContent?.trim() ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (cliCopyStatus) cliCopyStatus.textContent = 'Copied CLI commands.';
    } catch {
      if (cliCopyStatus) cliCopyStatus.textContent = 'Clipboard unavailable. Select and copy the commands above.';
    }
  });

  function render() {
    connect.disabled = !ready || busy;
    fields.disabled = !session || busy;
    form.inert = fields.disabled;
  }
  function walletChanged() {
    ++attempt;
    session = null;
    form.reset();
    status.textContent = 'Wallet changed or disconnected. Connect again to continue.';
    sealStatus.textContent = '';
    render();
  }

  let contract;
  try {
    contract = liveContract(import.meta.env.VITE_TEAMSEAL_CONTRACT_ID, import.meta.env.VITE_TEAMSEAL_CONTRACT_VERSION);
  } catch {
    element('onboarding-contract').textContent = 'Testnet registration configuration is invalid.';
    status.textContent = 'Wallet onboarding is disabled. Use the CLI or contact the organizer.';
    return;
  }
  element('onboarding-contract').textContent = `${contract.id === defaultContract.id && contract.version === defaultContract.version ? 'TeamSeal #1303' : 'Configured testnet contract'} · v${contract.version} · ${contract.id}`;

  connect.addEventListener('click', async () => {
    if (busy) return;
    const provider = connectedWallet();
    if (typeof provider?.request !== 'function') {
      status.textContent = 'No wallet found. Install MetaMask, open this page in your wallet browser, or use the CLI fallback opened below.';
      openCliFallback();
      return;
    }
    const current = ++attempt;
    const isCurrent = () => current === attempt && connectedWallet() === provider;
    busy = true;
    session = null;
    form.reset();
    sealStatus.textContent = '';
    status.textContent = 'Connecting to Terminal 3 testnet. Approve the wallet prompts.';
    render();
    try {
      // Request access immediately while the click has user activation. Load no SDK otherwise.
      const account = walletAccount(await provider.request({ method: 'eth_requestAccounts' }));
      if (observedProvider !== provider) {
        observedProvider = provider;
        for (const event of ['accountsChanged', 'chainChanged', 'disconnect']) {
          provider.on?.(event, () => { if (observedProvider === provider) walletChanged(); });
        }
      }
      if (!isCurrent()) return;
      const { openWalletSession } = await import('./live-wallet.ts');
      const connected = await openWalletSession(provider, account, contract, isCurrent);
      if (!isCurrent()) return;
      session = connected;
      status.textContent = `Connected to testnet: ${session.redactedDid}`;
    } catch (error) {
      if (isCurrent()) {
        const rejected = !!error && typeof error === 'object' && 'code' in error && error.code === 4001;
        status.textContent = rejected
          ? 'Wallet access was declined. You can try again.'
          : 'Could not establish a Terminal 3 testnet session (browser CORS or network blocked). Use the CLI fallback opened below.';
        if (!rejected) openCliFallback();
      }
    } finally {
      busy = false;
      render();
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!session || busy || !element<HTMLInputElement>('live-consent').checked) return;
    let profile;
    try {
      profile = parseProfile({ role: get('role'), skills: get('skills'), offset: get('offset'), languages: get('languages'), contact: get('contact') });
    } catch {
      sealStatus.textContent = 'Check the profile fields, comma-separated lists, and UTC offset.';
      return;
    }
    const current = attempt;
    busy = true;
    sealStatus.textContent = 'Submitting to Terminal 3 testnet…';
    render();
    try {
      await session.seal(profile);
      if (current === attempt) {
        form.reset();
        sealStatus.textContent = 'Confirmed by the testnet contract: sealed: true';
      }
    } catch {
      if (current === attempt) sealStatus.textContent = 'No seal confirmation received. Check the connected wallet and contract before retrying; the request may already have reached testnet.';
    } finally {
      busy = false;
      render();
    }
  });
  ready = true;
  render();
}
