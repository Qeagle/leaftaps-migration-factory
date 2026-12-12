import { expect } from '@playwright/test';
import { Given, Then } from '../bdd';

Given('I open the Create Lead form', async ({ crmHomePage, createLeadPage }) => {
  await crmHomePage.openCrm();
  await createLeadPage.open();
});

Then('the View Lead page should be displayed', async ({ page }) => {
  await expect(page).toHaveTitle('View Lead | opentaps CRM');
});
