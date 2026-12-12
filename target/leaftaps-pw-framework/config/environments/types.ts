import type { BaseEnvironmentConfig } from '@testleaf/pw-asset/config';
import type { EnvName } from '../environment.schema';

export interface EnvironmentConfig extends BaseEnvironmentConfig {
  name: EnvName;
}
