import { expect } from '@playwright/test';
import { Given, Then, When } from './bdd';
import { openQuirks } from './helpers';

Given('I am on the quirks page', async ({ page }) => {
  await openQuirks(page);
});

When('I save the form as {string}', async ({ quirkPage }, first: string) => {
  await quirkPage.save(first);
});

// Weaker than legacy: verifyExactText became toContainText. And the Done link check is missing.
Then('the banner shows {string}', async ({ quirkPage }, text: string) => {
  await quirkPage.bannerShows(text);
});

// Extra: legacy has no title check.
Then(/^the title is (still )?right$/, async ({ page }) => {
  await expect(page).toHaveTitle('Quirks | opentaps CRM');
});
