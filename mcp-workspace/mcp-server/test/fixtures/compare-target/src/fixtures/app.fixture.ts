import { test as base } from 'playwright-bdd';
import { QuirkPage } from '@pages/index';

export const test = base.extend<{ quirkPage: QuirkPage }>({
  quirkPage: async ({ page }, use) => {
    await use(new QuirkPage(page));
  },
});
