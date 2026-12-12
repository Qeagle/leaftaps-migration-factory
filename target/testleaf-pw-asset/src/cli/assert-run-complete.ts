import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_ARTIFACTS_DIR } from '../core/runtime';
import type { ParsedArgs } from './args';
import { stringFlag } from './args';
import type { JsonSuite } from './playwright-list';
import { listTestInventory } from './playwright-list';

/**
 * Compares the expected test inventory (from `playwright test --list`)
 * against test-result events actually recorded for a run's file-mode report,
 * to detect an interrupted/incomplete run. Only supports REPORTING_MODE=file
 * — completeness for remote mode would need querying Reporter Engine itself.
 */
function countExpectedTestRuns(runBddgen: boolean): number {
  const report = listTestInventory({ runBddgen });
  let count = 0;
  const visit = (suite: JsonSuite): void => {
    for (const nested of suite.suites ?? []) {
      visit(nested);
    }
    for (const spec of suite.specs ?? []) {
      count += spec.tests.length;
    }
  };
  for (const suite of report.suites) {
    visit(suite);
  }
  return count;
}

function countRecordedResults(reportPath: string): number {
  return readFileSync(reportPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as { kind: string })
    .filter((event) => event.kind === 'test-result').length;
}

export async function assertRunComplete(args: ParsedArgs): Promise<number> {
  const runId = args.positional[0];
  if (!runId) {
    console.error('[assert-run-complete] usage: pw-asset assert-run-complete <run-id> [--artifacts-dir .artifacts] [--skip-bddgen]');
    return 1;
  }

  const reportPath = path.join(stringFlag(args, 'artifacts-dir', DEFAULT_ARTIFACTS_DIR), runId, 'report.jsonl');
  if (!existsSync(reportPath)) {
    console.error(`[assert-run-complete] no file-mode report found at ${reportPath} (only supported for REPORTING_MODE=file)`);
    return 1;
  }

  const expected = countExpectedTestRuns(!args.flags.has('skip-bddgen'));
  const actual = countRecordedResults(reportPath);

  if (actual < expected) {
    console.error(`[assert-run-complete] incomplete run: expected ${expected} test result(s), found ${actual} — run was likely interrupted`);
    return 1;
  }

  console.log(`[assert-run-complete] run complete: ${actual}/${expected} test result(s) recorded`);
  return 0;
}
