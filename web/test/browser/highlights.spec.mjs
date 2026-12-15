import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

const fixture = {
  mode: 'live', snapshotUtc: '2026-12-15T08:30:05.000Z', hashedUniqueDids: 2,
  totalChecks: 4, creditsConsumedBaseUnits: '9007199254740993123', checksWithKnownCredits: 4,
};

async function seal(page) {
  const input = page.getByLabel('Your QA DID');
  await input.fill('did:example:my-test-profile');
  await input.press('Enter');
  await expect(page.locator('#qa-balance')).toHaveText('3');
}

async function downloadJson(page, label, mode) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^teamseal-jury-${mode}-.*Z\\.json$`));
  return JSON.parse(await readFile(await download.path(), 'utf8'));
}

test('batch ranking, revoke, reseal and re-grant only affect QA', async ({ page }) => {
  await page.route('**/traction.json', route => route.fulfill({ json: fixture }));
  await page.goto('/');
  await expect(page.locator('#grant-status')).toHaveText('Not issued');
  await seal(page);
  await expect(page.locator('#grant-status')).toHaveText('Active · QA');
  await expect(page.locator('#mandate-functions')).toHaveText('check-match');
  await expect(page.locator('#mandate-paths')).toHaveText('0');
  await expect(page.locator('#mandate-egress')).toHaveText('0');
  const match = page.getByRole('button', { name: 'Run match check', exact: true });
  await page.getByLabel('Teammate QA DIDs').fill('did:example:z\ndid:key:private-fixture\ndid:example:z\ndid:example:a');
  await match.click();
  await expect(page.getByRole('table')).toBeVisible();
  const scores = (await page.locator('#ranked-rows tr td:last-child').allTextContents()).map(Number);
  expect(scores).toHaveLength(2);
  expect(scores[0]).toBeGreaterThanOrEqual(scores[1]);
  await expect(page.locator('#skipped-lines')).toContainText('Line 3: Duplicate');
  await expect(page.locator('#match-feedback')).toContainText('2 QA credits debited');
  await expect(page.locator('#qa-balance')).toHaveText('1');
  await page.getByRole('button', { name: 'Revoke Grant' }).click();
  await expect(page.locator('#grant-status')).toHaveText('Revoked · QA');
  await expect(match).toBeDisabled();
  await page.getByRole('button', { name: 'Reseal Profile' }).click();
  await expect(page.locator('#profile-status')).toContainText('revision 2');
  await expect(match).toBeDisabled();
  await expect(page.locator('#qa-balance')).toHaveText('1');
  await page.getByRole('button', { name: 'Enable QA Grant' }).click();
  await expect(match).toBeEnabled();
  await expect(page.locator('#live-checks')).toHaveText('4');
});

test('card and composers land on the same public code without auto-check or DID in the URL', async ({ page, baseURL, context }) => {
  await page.route('**/traction.json', route => route.fulfill({ json: fixture }));
  await page.goto('/');
  await seal(page);
  await page.getByLabel('Team or project').fill('TeamSeal');
  await page.getByLabel('Open role').fill('Rust engineer');
  await page.getByLabel('Key skills').fill('WASM');
  await page.getByRole('button', { name: 'Generate card' }).click();
  await expect(page.getByText('T3-Verified Builder · QA preview (not verified)', { exact: true })).toBeVisible();
  const instant = new URL(await page.getByLabel('Instant QA link').inputValue());
  expect(instant.hash).toMatch(/^#check=ts-[0-9a-f]{24}$/);
  expect(instant.search).toBe('');
  expect(instant.href).not.toContain('my-test-profile');
  const cardHref = new URL(await page.getByRole('link', { name: 'Open instant QA check' }).getAttribute('href'));
  expect(cardHref.hash).toBe(instant.hash);
  for (const [action, tag] of [['Compose on X', '@terminal3io'], ['Share on Telegram', '@terminal3developer']]) {
    const composer = new URL(await page.getByRole('link', { name: action }).getAttribute('href'));
    expect(composer.searchParams.get('url')).toBe(instant.href);
    expect(composer.searchParams.get('text')).toContain(tag);
  }
  const recipient = await context.newPage();
  await recipient.route('**/traction.json', route => route.fulfill({ json: fixture }));
  await recipient.goto(new URL(instant.hash, baseURL).href);
  await expect(recipient.getByRole('heading', { name: 'Instant QA Match-Check' })).toBeFocused();
  const check = recipient.getByRole('button', { name: 'Run instant QA check' });
  await expect(check).toBeDisabled();
  await recipient.getByRole('button', { name: 'Go to Seal Profile' }).click();
  await expect(recipient.getByLabel('Your QA DID')).toBeFocused();
  await seal(recipient);
  await expect(recipient.locator('#qa-checks')).toHaveText('0');
  await check.click();
  await expect(recipient.locator('#qa-checks')).toHaveText('1');
  await expect(recipient.locator('#ranked-rows')).toContainText(instant.hash.slice(7));
  await recipient.getByRole('button', { name: 'Revoke Grant' }).click();
  await expect(check).toBeDisabled();
  await expect(recipient.locator('#live-checks')).toHaveText('4');
  await recipient.goto(new URL('#check=invalid', baseURL).href);
  await expect(recipient.locator('#instant-code')).toHaveText('Invalid public builder code.');
  await expect(check).toBeHidden();
  await recipient.close();
});

test('jury downloads keep live and QA proof separate and invalidate live export after bad refresh', async ({ page }) => {
  let response = { mode: 'qa' };
  await page.route('**/traction.json', route => route.fulfill({ json: response }));
  await Promise.all([page.waitForResponse('**/traction.json'), page.goto('/')]);
  const live = page.getByRole('button', { name: 'Export live JSON' });
  await expect(live).toBeDisabled();
  const qa = await downloadJson(page, 'Export QA JSON', 'qa');
  expect(qa).toMatchObject({ mode: 'qa', evidence: 'demo-not-grant-traction', snapshot: { source: 'qa', demoCreditsConsumed: 0 } });
  expect(qa.exportedAtUtc).toMatch(/Z$/);
  response = { ...fixture, forbidden: 'did:example:should-not-export' };
  await page.getByRole('button', { name: 'Refresh live' }).click();
  await expect(live).toBeEnabled();
  const proof = await downloadJson(page, 'Export live JSON', 'live');
  expect(proof.snapshot).toEqual(fixture);
  expect(proof.exportedAtUtc).toMatch(/Z$/);
  response = { ...fixture, checksWithKnownCredits: 1 };
  await page.getByRole('button', { name: 'Refresh live' }).click();
  await expect(page.locator('#live-state')).toHaveText('Live unavailable');
  await expect(live).toBeDisabled();
});
