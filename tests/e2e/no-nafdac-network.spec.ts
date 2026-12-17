import { test, expect } from '@playwright/test';

test.describe('Zero Outbound NAFDAC Network Calls Guard', () => {
  test('Manual entry -> Result flow makes zero browser requests to any nafdac.gov.ng host', async ({ page }) => {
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
        // non-URL schemes
      }
      await route.continue();
    });

    await page.goto('/review/enter');
    await page.fill('#regNo', 'A1-7128');
    await page.fill('#product', 'Digestive the original');
    await page.fill('#brand', 'McVities');
    await page.fill('#manufacturer', 'Pladis');
    await page.fill('#expiry', '131026');
    await page.click('button:has-text("Look Up & Verify")');

    await page.waitForURL('**/result', { timeout: 20000 });
    expect(nafdacRequests).toEqual([]);
  });
});
