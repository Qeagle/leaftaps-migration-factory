import type { RawEnv } from '../environment.schema';
import type { EnvironmentConfig } from './types';

export function buildDemoEnvironmentConfig(raw: RawEnv): EnvironmentConfig {
  return {
    name: 'demo',
    appBaseUrl: raw.DEMO_APP_BASE_URL,
    appCredentials: { username: raw.DEMO_APP_USERNAME, password: raw.DEMO_APP_PASSWORD },
  };
}
