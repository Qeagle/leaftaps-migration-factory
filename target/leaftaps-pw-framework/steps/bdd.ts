import { createBdd } from 'playwright-bdd';
import { test } from '@fixtures/application.fixture';

// Re-exported so playwright-bdd can locate the composed test and import it into
// the specs it generates under .features-gen/.
export { test };

/**
 * Gherkin keywords bound to the project's composed `test`, so every step and
 * hook can request any fixture (page objects, API clients, cleanup, ctx) by
 * name. Step text matches regardless of the Given/When/Then keyword used.
 */
export const { Given, When, Then, Before, After } = createBdd(test);
