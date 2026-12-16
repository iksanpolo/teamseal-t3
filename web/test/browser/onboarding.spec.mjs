import { test, expect } from '@playwright/test';

const contractId = 'z:dc439d3565dbc4d830f224afd9886d20688493f0:teamseal';
const hex = `fabc${'0'.repeat(32)}4321`;
const fakeDid = `did:t3n:${hex}`;
const contact = 'private-fixture@example.test';
const sdkChunk = /\/assets\/index\.esm-[\w-]+\.js$/;
const wasmFile = /\/assets\/session\.core-[\w-]+\.wasm$/;
const connectButton = page => page.getByRole('button', { name: /Connect Wallet/ });
const wallet = page => page.addInitScript(account => {
  const listeners = new Map();
  window.walletTrace = [];
  window.ethereum = {
    async request({ method }) {
      window.walletTrace.push(method);
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account];
      if (method === 'personal_sign') return 'fixture signature';
      throw Error('unexpected fixture wallet request');
    },
    on(event, fn) { listeners.set(event, fn); },
  };
  window.changeFixtureAccount = () => listeners.get('accountsChanged')?.([]);
}, `0x${hex}`);

async function isolate(page) {
  await page.route('**/traction.json', route => route.fulfill({ json: { mode: 'qa' } }));
}

test('no wallet: SDK is not loaded and Telegram shares a current-origin code only', async ({ page, baseURL }) => {
  await isolate(page);
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.goto('/?probe=must-not-share');
  await connectButton(page).click();
  await expect(page.locator('#wallet-status')).toContainText('No wallet found');
  await expect(page.getByRole('link', { name: 'Install MetaMask' })).toHaveAttribute('href', 'https://metamask.io/download/');
  await page.getByRole('link', { name: 'Use the CLI instead' }).click();
  await expect(page.locator('#live-cli')).toHaveAttribute('open', '');
  expect(requests.some(url => sdkChunk.test(url) || wasmFile.test(url) || url.includes('/assets/live-wallet-'))).toBe(false);
  const onboarding = page.locator('#live-onboarding');
  const invite = new URL(await onboarding.getByRole('link', { name: 'Share to Telegram' }).getAttribute('href'));
  const target = new URL(invite.searchParams.get('url'));
  expect(`${target.origin}${target.pathname}`).toBe(new URL('/', baseURL).href);
  expect(target.hash).toMatch(/^#check=ts-[a-f0-9]{24}$/);
  expect(target.search).toBe('');
  expect(invite.searchParams.get('text')).toContain('Try your DID');
  await expect(onboarding.getByRole('link', { name: 'Telegram @terminal3developer' })).toHaveAttribute('href', 'https://t.me/terminal3developer');
});

test('fixture SDK: direct seal uses own wallet, confirms exactly, clears contact and never changes QA', async ({ page }) => {
  await isolate(page);
  await wallet(page);
  const consoleMessages = [];
  page.on('console', message => consoleMessages.push(message.text()));
  await page.route(sdkChunk, route => route.fulfill({ contentType: 'application/javascript', body: `
    export const loadWasmComponent = async () => ({});
    export const fetchTrustedManifest = async (network, {baseUrl}) => ({network,baseUrl});
    export const metamask_sign = account => async () => window.ethereum.request({method:'personal_sign',params:['fixture challenge',account]});
    export const createEthAuthInput = account => ({ account });
    export class T3nClient {
      constructor(options) { this.options = options; window.authFixture = options.trustAnchor; }
      async handshake() {}
      async authenticate({account}) {
        if(account !== ${JSON.stringify(`0x${hex}`)}) throw Error('unexpected auth account');
        await this.options.handlers.EthSign({});
        return { value: ${JSON.stringify(fakeDid)} };
      }
      async executeAndDecode(payload) { window.sealFixture = payload; return {sealed:true}; }
    }
  ` }));
  await page.goto('/');
  await expect(page.locator('#live-seal-form')).toHaveAttribute('inert', '');
  await connectButton(page).click();
  await expect(page.locator('#wallet-status')).toHaveText('Connected to testnet: did:t3n:fabc...4321');
  expect(await page.evaluate(() => window.walletTrace)).toContain('personal_sign');
  expect(await page.evaluate(() => window.authFixture)).toEqual({ network: 'testnet', baseUrl: 'https://cn-api.sg.testnet.t3n.terminal3.io' });
  for (const [id, value] of Object.entries({ role: 'Developer', skills: 'Rust,WASM', offset: '420', languages: 'id,en', contact })) await page.locator(`#live-${id}`).fill(value);
  await page.locator('#live-consent').check();
  await page.getByRole('button', { name: 'Seal Profile Live', exact: true }).click();
  await expect(page.locator('#live-seal-status')).toHaveText('Confirmed by the testnet contract: sealed: true');
  await expect(page.locator('#live-contact')).toHaveValue('');
  expect(await page.evaluate(() => window.sealFixture)).toEqual({ contract_id: contractId, contract_version: '0.1.0', function_name: 'seal-profile', input: { role:'Developer', skills:['Rust','WASM'], timezone_minutes:420, languages:['id','en'], contact } });
  await expect(page.locator('#qa-dids')).toHaveText('0');
  await expect(page.locator('#qa-checks')).toHaveText('0');
  await expect(page.locator('#live-checks')).toHaveText('—');
  expect(await page.locator('body').innerText()).not.toContain(fakeDid);
  expect(page.url()).not.toContain(fakeDid);
  expect(page.url()).not.toContain(contact);
  expect(consoleMessages.join('\n')).not.toContain(fakeDid);
  expect(consoleMessages.join('\n')).not.toContain(contact);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  await page.evaluate(() => window.changeFixtureAccount());
  await expect(page.locator('#live-seal-form')).toHaveAttribute('inert', '');
  await expect(page.locator('#wallet-status')).toContainText('Wallet changed');
  await expect(page.locator('#live-seal-status')).toBeEmpty();
});

test('real SDK and WASM load on demand and fail closed when the testnet request is blocked', async ({ page }) => {
  await isolate(page);
  await wallet(page);
  await page.route('https://cn-api.sg.testnet.t3n.terminal3.io/**', route => route.abort());
  await page.goto('/');
  const wasm = page.waitForResponse(wasmFile);
  await connectButton(page).click();
  const response = await wasm;
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('application/wasm');
  await expect(page.locator('#wallet-status')).toContainText('Could not establish a Terminal 3 testnet session', { timeout: 20000 });
  await expect(page.locator('#live-cli')).toHaveAttribute('open', '');
  await expect(page.locator('#cli-commands')).toContainText(contractId);
  await expect(page.locator('#live-seal-form')).toHaveAttribute('inert', '');
  expect(await page.evaluate(() => window.walletTrace)).not.toContain('personal_sign');
});

test('no JS: live seal fields cannot submit or serialize', async ({ browser, baseURL, viewport }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport });
  try {
    const page = await context.newPage();
    const requests = [];
    page.on('request', request => { if (request.isNavigationRequest()) requests.push(request.url()); });
    await page.goto(baseURL);
    const form = page.locator('#live-seal-form');
    await expect(form).toHaveAttribute('inert', '');
    await expect(form.locator('[name]')).toHaveCount(0);
    expect(await form.locator('input:not([disabled])').first().evaluate(node => node.matches(':disabled'))).toBe(true);
    await page.keyboard.type(contact);
    await page.keyboard.press('Enter');
    await expect(page.locator('#live-contact')).toHaveValue('');
    expect(requests).toEqual([page.url()]);
  } finally { await context.close(); }
});
