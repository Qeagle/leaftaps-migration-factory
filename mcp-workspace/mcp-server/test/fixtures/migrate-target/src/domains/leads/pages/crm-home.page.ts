import type { Page } from '@playwright/test';

/**
 * Post-login navigation: home → CRM/SFA → Leads tab.
 * @legacy HomePage MyHomePage
 */
export class CrmHomePage {
  constructor(private readonly page: Page) {}

  async gotoHome(): Promise<void> {
    await this.page.goto('/opentaps/control/main');
  }

  async openCrm(): Promise<void> {
    await this.page.getByRole('link', { name: 'CRM/SFA' }).click();
  }

  async openLeadsTab(): Promise<void> {
    await this.page.getByRole('link', { name: 'Leads', exact: true }).click();
  }
}
