import { test as base } from '@fixtures/base.fixture';
import { CrmHomePage } from './pages/crm-home.page';
import { CreateLeadPage } from './pages/create-lead.page';
import { ViewLeadPage } from './pages/view-lead.page';

export interface LeadsFixtures {
  crmHomePage: CrmHomePage;
  createLeadPage: CreateLeadPage;
  viewLeadPage: ViewLeadPage;
}

export const test = base.extend<LeadsFixtures>({
  crmHomePage: async ({ page }, use) => {
    await use(new CrmHomePage(page));
  },
  createLeadPage: async ({ page }, use) => {
    await use(new CreateLeadPage(page));
  },
  viewLeadPage: async ({ page }, use) => {
    await use(new ViewLeadPage(page));
  },
});

export { expect } from '@playwright/test';
