import type { BrowserContext } from '@playwright/test';

/** Structurally matches whatever the installed Playwright version returns from storageState(). */
export type AuthStorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface AuthSession {
  storageState: AuthStorageState;
  authenticatedAt: string;
}

/** Implemented per-application by src/domains/authentication (real login page + adapter). */
export interface LoginContract {
  login(credentials: LoginCredentials): Promise<AuthSession>;
}
