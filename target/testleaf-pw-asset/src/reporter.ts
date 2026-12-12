/**
 * Playwright reporter entry point. Reference it from a Playwright config as
 * `['@testleaf/pw-asset/reporter', { testSuite: '<project>' }]`, or let
 * `defineFrameworkConfig` add it for you.
 */
export { default } from './reporting/custom.reporter';
