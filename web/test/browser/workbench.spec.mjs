import { test, expect } from '@playwright/test';

const errors = new WeakMap();
test.beforeEach(async ({ page }) => {
  const messages = [];
  errors.set(page, messages);
  page.on('pageerror', error => messages.push(error.message));
  page.on('console', message => { if (message.type() === 'error') messages.push(message.text()); });
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));

test('QA checks update local counters, not live traction', async ({ page }) => {
  await page.route('**/traction.json', route => route.fulfill({ json: {
    mode: 'live', snapshotUtc: '2026-12-15T08:30:05.000Z', hashedUniqueDids: 7,
    totalChecks: 12, creditsConsumedBaseUnits: '986700', checksWithKnownCredits: 12,
  } }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Public Traction Dashboard' })).toBeVisible();
  await expect(page.locator('#live-checks')).toHaveText('12');
  await expect(page.locator('#live-time')).toHaveText('2026-12-15T08:30:05.000Z');
  await expect(page.getByRole('button', { name: 'Run match check' })).toBeDisabled();
  const did = page.getByLabel('Your QA DID');
  await did.fill('did:key:real');
  await did.press('Enter');
  await expect(page.locator('#seal-feedback')).toContainText('synthetic DID');
  await did.fill('did:example:builder');
  await did.press('Enter');
  await expect(page.locator('#qa-balance')).toHaveText('3');
  await page.getByLabel('Teammate QA DID').fill('did:example:peer');
  await page.getByRole('button', { name: 'Run match check' }).click();
  await expect(page.locator('#qa-balance')).toHaveText('2');
  await expect(page.locator('#qa-dids')).toHaveText('1');
  await expect(page.locator('#qa-checks')).toHaveText('1');
  await expect(page.locator('#qa-credits')).toHaveText('1');
  await expect(page.locator('#live-checks')).toHaveText('12');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

test('a non-live response shows unavailable instead of QA or zero values', async ({ page }) => {
  await page.route('**/traction.json', route => route.fulfill({ json: { mode: 'qa' } }));
  await page.goto('/');
  await expect(page.locator('#live-state')).toHaveText('Live unavailable');
  await expect(page.locator('#live-dids')).toHaveText('—');
  await expect(page.locator('#qa-dids')).toHaveText('0');
});

test('card permalink renders in a fresh context and composers target the right tags', async ({ page, browser }) => {
  await page.route('**/traction.json', route => route.fulfill({ json: { mode: 'qa' } }));
  await page.goto('/');
  await page.getByLabel('Team or project').fill('Seal & Co');
  await page.getByLabel('Open role').fill('Rust engineer');
  await page.getByLabel('Key skills').fill('WASM + testing');
  await page.getByRole('button', { name: 'Generate card' }).click();
  const downloadButton = page.getByRole('button', { name: 'Download PNG' });
  await expect(downloadButton).toBeVisible({ timeout: 1500 });
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  expect(download.suggestedFilename()).toBe('teamseal-looking-for-teammate.png');
  const png = await (await import('node:fs/promises')).readFile(await download.path());
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
  const x = new URL(await page.getByRole('link', { name: 'Compose on X' }).getAttribute('href'));
  const tg = new URL(await page.getByRole('link', { name: 'Share on Telegram' }).getAttribute('href'));
  expect(x.searchParams.get('text')).toContain('@terminal3io');
  expect(tg.searchParams.get('text')).toContain('@terminal3developer');
  const receiver = await browser.newPage();
  try {
    const card = new URL(await page.getByLabel('Card link', { exact: true }).inputValue());
    await receiver.goto(`http://127.0.0.1:4173/${card.hash}`);
    await expect(receiver.getByRole('heading', { name: 'Looking for Teammate' })).toBeVisible();
    await expect(receiver.getByText('Rust engineer')).toBeVisible();
    const cardView = receiver.getByRole('article', { name: 'Public teammate card' });
    const invite = new URL(await cardView.getByRole('link', { name: 'Share to Telegram' }).getAttribute('href'));
    const target = new URL(invite.searchParams.get('url'));
    expect(`${target.origin}${target.pathname}`).toBe(new URL('/', receiver.url()).href);
    expect(target.hash).toMatch(/^#check=ts-[0-9a-f]{24}$/);
    expect(invite.searchParams.get('text')).toContain('Try your DID');
    await expect(cardView.getByRole('link', { name: '@terminal3developer' })).toHaveAttribute('href', 'https://t.me/terminal3developer');
    await expect(cardView.getByRole('link', { name: '@terminal3io' })).toHaveAttribute('href', 'https://x.com/terminal3io');
    await expect(receiver.getByRole('heading', { name: 'Public Traction Dashboard' })).toBeHidden();
  } finally { await receiver.close(); }
});
