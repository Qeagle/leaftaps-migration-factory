import type { LoginCredentials } from '../core/auth';

/** Minimum shape every project's resolved environment must provide to the base fixtures. */
export interface BaseEnvironmentConfig {
  name: string;
  appBaseUrl: string;
  appCredentials: LoginCredentials;
}
