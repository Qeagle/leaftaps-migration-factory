import type { Browser } from '@playwright/test';
import type { AuthSession, LoginContract, LoginCredentials } from '@testleaf/pw-asset';
import { LoginPage } from './pages/login.page';

/**
 * Implements the asset's login contract against LeafTaps. Uses a throwaway
 * browser context purely to log in and capture storageState; tests then reuse
 * the session (one login per worker, not per test).
 */
export class ApplicationLoginAdapter implements LoginContract {
  constructor(
    private readonly browser: Browser,
    private readonly baseUrl: string,
  ) {}

  async login(credentials: LoginCredentials): Promise<AuthSession> {
    const context = await this.browser.newContext({ baseURL: this.baseUrl });
    try {
      const page = await context.newPage();
      const loginPage = new LoginPage(page);
      await loginPage.goto();
      await loginPage.submitCredentials(credentials.username, credentials.password);
      // The post-login home page shows the CRM/SFA entry link.
      await page.getByRole('link', { name: 'CRM/SFA' }).waitFor({ state: 'visible', timeout: 30_000 });
      const storageState = await context.storageState();
      return { storageState, authenticatedAt: new Date().toISOString() };
    } finally {
      await context.close();
    }
  }
}
