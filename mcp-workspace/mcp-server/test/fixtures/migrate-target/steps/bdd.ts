import { createBdd } from 'playwright-bdd';
import { test } from '@domains/leads/leads.fixture';

export { test };
export const { Given, When, Then } = createBdd(test);
