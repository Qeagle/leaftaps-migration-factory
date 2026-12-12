import type { Page } from '@playwright/test';

export async function openQuirks(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'CRM/SFA' }).click();
}
