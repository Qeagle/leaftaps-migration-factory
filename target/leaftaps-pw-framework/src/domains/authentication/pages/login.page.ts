import type { Page, Locator } from '@playwright/test';

/** Locators/actions for the LeafTaps login page (/opentaps/control/main). */
export class LoginPage {
  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly loginButton: Locator;

  constructor(private readonly page: Page) {
    this.usernameInput = page.locator('#username');
    this.passwordInput = page.locator('#password');
    this.loginButton = page.locator('.decorativeSubmit');
  }

  async goto(): Promise<void> {
    await this.page.goto('/opentaps/control/main');
    await this.usernameInput.waitFor({ state: 'visible', timeout: 30_000 });
  }

  async submitCredentials(username: string, password: string): Promise<void> {
    await this.usernameInput.fill(username);
    await this.passwordInput.fill(password);
    await this.loginButton.click();
  }
}
