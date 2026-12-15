import { test, expect } from '@playwright/test';

// A real no-JS context: only the test driver can evaluate the DOM.
test('QA forms are inert and do not serialize DIDs without JavaScript', async ({ browser, baseURL, viewport }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport });
  try {
    const page = await context.newPage();
    const navigations = [];
    page.on('request', request => { if (request.isNavigationRequest()) navigations.push(request.url()); });
    await page.goto(baseURL);
    const initialUrl = page.url();
    for (const id of ['seal-form', 'match-form']) {
      const form = page.locator(`#${id}`);
      await expect(form).toHaveAttribute('inert', '', { timeout: 1500 });
      await expect(form.locator('input[name], textarea[name]')).toHaveCount(0);
      const input = form.locator('input, textarea');
      expect(await input.evaluate(node => {
        node.focus();
        return document.activeElement === node;
      })).toBe(false);
      await page.keyboard.type('did:example:private-fixture');
      await page.keyboard.press('Enter');
      await expect(input).toHaveValue('');
    }
    await expect(page).toHaveURL(initialUrl);
    expect(navigations).toEqual([initialUrl]);
  } finally { await context.close(); }
});

test('empty live snapshots show no credit total; a claimed total at 0/0 is rejected', async ({ page }) => {
  const snapshot = {
    mode: 'live', snapshotUtc: '2026-12-15T08:30:05.000Z', hashedUniqueDids: 0,
    totalChecks: 0, creditsConsumedBaseUnits: '7', checksWithKnownCredits: 0,
  };
  await page.route('**/traction.json', route => route.fulfill({ json: snapshot }));
  await Promise.all([page.waitForResponse('**/traction.json'), page.goto('/')]);
  await expect(page.locator('#live-state')).toHaveText('Live unavailable', { timeout: 1500 });
  await expect(page.locator('#live-credits')).toHaveText('—');
  snapshot.creditsConsumedBaseUnits = null;
  await page.getByRole('button', { name: 'Refresh live' }).click();
  await expect(page.locator('#live-state')).toHaveText('Live snapshot');
  await expect(page.locator('#live-checks')).toHaveText('0');
  await expect(page.locator('#live-credits')).toHaveText('—');
  await expect(page.locator('#credit-coverage')).toHaveText('No checks yet');
});
