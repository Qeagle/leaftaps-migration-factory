import { expect } from '@playwright/test';
import { Then } from '../bdd';

// Already written by hand with the legacy text: migrate_test must reuse it.
Then('Verify the Page Title', async ({ page }) => {
  await expect(page).toHaveTitle('View Lead | opentaps CRM');
});
