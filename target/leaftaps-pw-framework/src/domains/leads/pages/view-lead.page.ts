import type { Page, Locator } from '@playwright/test';

/** View Lead details page (title "View Lead | opentaps CRM"). */
export class ViewLeadPage {
  readonly companyName: Locator;
  readonly firstName: Locator;
  readonly lastName: Locator;
  readonly editLink: Locator;
  readonly deleteLink: Locator;

  constructor(private readonly page: Page) {
    this.companyName = page.locator('#viewLead_companyName_sp');
    this.firstName = page.locator('#viewLead_firstName_sp');
    this.lastName = page.locator('#viewLead_lastName_sp');
    this.editLink = page.getByRole('link', { name: 'Edit', exact: true });
    this.deleteLink = page.getByRole('link', { name: 'Delete', exact: true });
  }

  async title(): Promise<string> {
    return this.page.title();
  }

  /** Lead id as shown in the company field, e.g. "Acme (10123)" → "10123". */
  async leadId(): Promise<string> {
    const text = (await this.companyName.innerText()).trim();
    const match = /\((\d+)\)/.exec(text);
    if (!match?.[1]) {
      throw new Error(`Could not read lead id from company field: "${text}"`);
    }
    return match[1];
  }
}
