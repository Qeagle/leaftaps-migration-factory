import type { Page, Locator } from '@playwright/test';
import type { LeadData } from '../data/lead.builder';

/** Create Lead form (Leads tab → "Create Lead"). */
export class CreateLeadPage {
  readonly companyName: Locator;
  readonly firstName: Locator;
  readonly lastName: Locator;
  readonly submit: Locator;

  constructor(private readonly page: Page) {
    this.companyName = page.locator('#createLeadForm_companyName');
    this.firstName = page.locator('#createLeadForm_firstName');
    this.lastName = page.locator('#createLeadForm_lastName');
    this.submit = page.locator('.smallSubmit');
  }

  async open(): Promise<void> {
    await this.page.getByRole('link', { name: 'Create Lead' }).click();
    await this.companyName.waitFor({ state: 'visible' });
  }

  async create(lead: LeadData): Promise<void> {
    await this.companyName.fill(lead.companyName);
    await this.firstName.fill(lead.firstName);
    await this.lastName.fill(lead.lastName);
    await this.submit.click();
  }
}
