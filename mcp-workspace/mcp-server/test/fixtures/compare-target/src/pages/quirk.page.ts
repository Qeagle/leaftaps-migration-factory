import { expect, type Locator } from '@playwright/test';
import { BasePage } from './base.page';

export class QuirkPage extends BasePage {
  readonly banner: Locator = this.page.locator('[id="banner"]');

  get first(): Locator {
    return this.page.locator('#first');
  }

  async save(first: string): Promise<void> {
    await this.first.fill(first);
  }

  async bannerShows(text: string): Promise<void> {
    await expect(this.banner).toContainText(text);
  }
}
