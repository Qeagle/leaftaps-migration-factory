/** Options accepted by the framework's Playwright reporter (`@testleaf/pw-asset/reporter`). Must stay JSON-serializable. */
export interface FrameworkReporterOptions {
  /** Suite name sent to Reporter Engine / written to the file report (e.g. the consuming project's name). */
  testSuite: string;
  /** Defaults to `.artifacts`. */
  artifactsDir?: string;
  /**
   * Which tests get step-level reporting:
   * - 'all' (default): every `test.step` — with playwright-bdd, every Gherkin step.
   * - 'none': results only.
   * - string[]: only tests whose file path contains one of these folder names (e.g. ['flows']).
   */
  stepReporting?: 'all' | 'none' | readonly string[];
}
