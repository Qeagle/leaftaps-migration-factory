import { generateUniqueName } from '@testleaf/pw-asset';

export interface LeadData {
  companyName: string;
  firstName: string;
  lastName: string;
}

/**
 * Builds lead data with a unique per-call suffix so parallel workers never
 * collide on the shared public LeafTaps instance. Company and last names start
 * with `DATA_PREFIX` (when set) so each person's test data is easy to find and
 * clean up.
 */
export function buildLead(overrides: Partial<LeadData> = {}): LeadData {
  const prefix = process.env.DATA_PREFIX ?? '';
  return {
    companyName: `${prefix}${generateUniqueName('pw-co')}`,
    firstName: 'Pw',
    lastName: `${prefix}${generateUniqueName('Lead')}`,
    ...overrides,
  };
}
