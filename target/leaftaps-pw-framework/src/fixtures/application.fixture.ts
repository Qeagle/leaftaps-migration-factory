import { test as leadsTest } from '@domains/leads/leads.fixture';

/** Composition point for domain fixtures (use mergeTests when a second domain is added). */
export const test = leadsTest;

export { expect } from '@playwright/test';
