import { test, expect } from '@playwright/test';

test.describe('NAFDAC Handoff, User-Entered Official Evidence & Expiry Flow', () => {
  test('Partial-coverage number -> Could not confirm -> Copy & Open link -> Found match / No record / Mismatch + Expiry 131026 + Share receipt (zero NAFDAC network calls)', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    const nafdacRequests: string[] = [];
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      try {
        const host = new URL(url).hostname.toLowerCase();
        if (host === 'nafdac.gov.ng' || host.endsWith('.nafdac.gov.ng')) {
          nafdacRequests.push(url);
          await route.abort();
          return;
        }
      } catch {
        // non-HTTP scheme
      }
      await route.continue();
    });

    // 1. Reproduce screenshot case: A1-7128, food, McVities / Digestive the original / Pladis, expiry 131026
    await page.goto('/review/enter');
    await page.fill('#regNo', 'A1-7128');
    await page.selectOption('#category', 'food');
    await page.fill('#product', 'Digestive the original');
    await page.fill('#brand', 'McVities');
    await page.fill('#manufacturer', 'Pladis');
    await page.fill('#batch', 'MC5:036');
    await page.fill('#expiry', '131026');
    await page.click('button:has-text("Look Up & Verify")');

    await page.waitForURL('**/result', { timeout: 25000 });

    // 2. Ambiguous 6-digit expiry prompt appears above verdict -> confirm pre-selected 13 Oct 2026 -> Expired notice appears
    const ambiguousPrompt = page.getByTestId('ambiguous-expiry-prompt');
    await expect(ambiguousPrompt).toBeVisible();
    await expect(ambiguousPrompt).toContainText('13 Oct 2026');
    await expect(ambiguousPrompt).toContainText('26 Oct 2013');
    await page.getByRole('button', { name: 'Confirm date' }).click();

    const expiredNotice = page.getByTestId('expired-pack-notice');
    await expect(expiredNotice).toBeVisible();
    await expect(expiredNotice).toContainText('Expired date on pack');
    await expect(expiredNotice).toContainText('13 Oct 2026');

    // 3. Could not confirm verdict + Check it on NAFDAC card visible
    await expect(page.getByText('Result. Typed number')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What we found' })).toBeVisible();
    await expect(page.getByText('Could not confirm').first()).toBeVisible();

    const card = page.getByTestId('official-check-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Check it on NAFDAC');

    // 4. Copy puts A1-7128 on clipboard & shows "Number copied"
    await card.getByRole('button', { name: 'Copy A1-7128' }).click();
    await expect(card.getByText('Number copied')).toBeVisible();
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe('A1-7128');

    // 5. Open link has exact href, target="_blank", rel="noopener noreferrer", and accessible name
    const openLink = card.getByRole('link', {
      name: "Open NAFDAC's register, opens in a new tab",
    });
    await expect(openLink).toHaveAttribute('href', 'https://registration.nafdac.gov.ng/Home#verify');
    await expect(openLink).toHaveAttribute('target', '_blank');
    await expect(openLink).toHaveAttribute('rel', 'noopener noreferrer');

    // 6. Entering matching details -> Registered and matches + evidence label + share page preserves label
    await card.getByRole('button', { name: 'I have the result' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.locator('#official-product-name').fill('McVities Digestive the original');
    await dialog.locator('#official-maker').fill('Pladis');
    await dialog.getByRole('button', { name: 'Apply result' }).click();

    await expect(page.getByText('Registered and matches').first()).toBeVisible();
    const evidenceLabel = page.getByTestId('verdict-evidence-label');
    await expect(evidenceLabel).toContainText('Based on the NAFDAC result you entered on');

    // Verify share receipt & shared page also carry the user-entered official attribution label
    await page.getByRole('button', { name: 'Share this check' }).click();
    const receiptBox = page.getByTestId('share-receipt-box');
    await expect(receiptBox).toBeVisible();
    await expect(receiptBox).toContainText('Based on the NAFDAC result you entered on');
    const shareHref = await receiptBox.locator('a').getAttribute('href');
    expect(shareHref).toBeTruthy();

    // 7. Re-open official result editor -> enter "No record found" with exact-number confirmation -> Number problem wording
    await page.getByRole('button', { name: 'Update what NAFDAC showed' }).click();
    await page.getByTestId('official-check-card').getByRole('button', { name: 'I have the result' }).click();
    const dialog2 = page.getByRole('dialog');
    await dialog2.getByLabel('No record found').check();
    await dialog2.getByLabel('I typed exactly A1-7128 and NAFDAC showed no record.').check();
    await dialog2.getByRole('button', { name: 'Apply result' }).click();

    await expect(page.getByText('Number problem').first()).toBeVisible();
    await expect(
      page.getByText("You reported that NAFDAC's register showed no record for this number").first()
    ).toBeVisible();
    await expect(page.getByTestId('verdict-evidence-label')).toContainText(
      'Based on the NAFDAC result you entered on'
    );

    // 8. Re-open official result editor -> enter mismatched product/maker -> Number problem mismatch wording
    await page.getByRole('button', { name: 'Update what NAFDAC showed' }).click();
    await page.getByTestId('official-check-card').getByRole('button', { name: 'I have the result' }).click();
    const dialog3 = page.getByRole('dialog');
    await dialog3.getByLabel('Found a record').check();
    await dialog3.locator('#official-product-name').fill('Unrelated Tomato Paste');
    await dialog3.locator('#official-maker').fill('Different Factory Ltd');
    await dialog3.getByRole('button', { name: 'Apply result' }).click();

    await expect(page.getByText('Number problem').first()).toBeVisible();
    await expect(
      page.getByText("NAFDAC's record for this number describes a different product or maker.").first()
    ).toBeVisible();

    // 9. Open the share link created earlier and confirm shared page shows Registered and matches + evidence label
    await page.goto(shareHref!);
    await expect(page.getByText('Registered and matches').first()).toBeVisible();
    await expect(page.getByTestId('share-evidence-label')).toContainText(
      'Based on the NAFDAC result you entered on'
    );

    // Zero outbound requests to *.nafdac.gov.ng throughout the entire browser session
    expect(nafdacRequests).toEqual([]);
  });
});
