import { expect, test } from '@playwright/test';

test.describe('Echo Ramp widget embed', () => {
  test('SDK mounts iframe and widget emits ready', async ({ page }) => {
    await page.goto('/embed.html');

    await expect(page.locator('iframe[title="Echo Ramp"]')).toBeVisible({ timeout: 15_000 });

    await page.waitForFunction(
      () => (window as unknown as { __echoEvents: Array<{ type: string }> }).__echoEvents.some((e) => e.type === 'ready'),
      { timeout: 20_000 },
    );

    const events = await page.evaluate(() => (window as unknown as { __echoEvents: Array<{ type: string }> }).__echoEvents);
    expect(events.some((e) => e.type === 'step_changed')).toBe(true);
  });
});
