import type { AuthStorageState } from './login-contract';

export function findCookie(
  storageState: AuthStorageState,
  name: string,
): AuthStorageState['cookies'][number] | undefined {
  return storageState.cookies.find((cookie) => cookie.name === name);
}
