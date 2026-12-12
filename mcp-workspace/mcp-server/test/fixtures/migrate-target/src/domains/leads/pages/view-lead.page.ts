import type { Page, Locator } from '@playwright/test';

export class ViewLeadPage {
  readonly companyName: Locator;

  constructor(page: Page) {
    this.companyName = page.locator('#viewLead_companyName_sp');
  }
}
