import { expect } from '@playwright/test';
import { buildLead } from '@domains/leads/data/lead.builder';
import { Given, Then, When } from '../bdd';

Given('I open the Create Lead form', async ({ crmHomePage, createLeadPage }) => {
  await crmHomePage.openCrm();
  await crmHomePage.openLeadsTab();
  await createLeadPage.open();
});

When('I create a lead with a unique company and last name', async ({ createLeadPage, ctx }) => {
  const lead = buildLead();
  ctx.set('lead', lead);
  await createLeadPage.create(lead);
});

Then('the View Lead page should be displayed', async ({ page }) => {
  await expect(page).toHaveTitle('View Lead | opentaps CRM');
});

Then('the lead details should match what I entered', async ({ viewLeadPage, ctx }) => {
  const lead = ctx.get('lead');
  await expect(viewLeadPage.companyName).toContainText(lead.companyName);
  await expect(viewLeadPage.firstName).toHaveText(lead.firstName);
  await expect(viewLeadPage.lastName).toHaveText(lead.lastName);
});
