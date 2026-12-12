import type { RawEnv } from '../environment.schema';
import { buildDemoEnvironmentConfig } from './demo';
import type { EnvironmentConfig } from './types';

export type { EnvironmentConfig } from './types';

export function resolveEnvironmentConfig(raw: RawEnv): EnvironmentConfig {
  switch (raw.ENV) {
    case 'demo':
      return buildDemoEnvironmentConfig(raw);
    default: {
      const exhaustiveCheck: never = raw.ENV;
      throw new Error(`Unsupported environment: ${String(exhaustiveCheck)}`);
    }
  }
}
