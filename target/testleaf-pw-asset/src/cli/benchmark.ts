import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_ARTIFACTS_DIR } from '../core/runtime';
import type { ParsedArgs } from './args';
import { stringFlag } from './args';

/** Aggregates test durations and report sizing evidence for a given run's file-mode report. */

interface ReportEvent {
  kind: string;
  payload: Record<string, unknown>;
}

export async function benchmark(args: ParsedArgs): Promise<number> {
  const runId = args.positional[0];
  if (!runId) {
    console.error('[benchmark] usage: pw-asset benchmark <run-id> [--artifacts-dir .artifacts]');
    return 1;
  }

  const reportPath = path.join(stringFlag(args, 'artifacts-dir', DEFAULT_ARTIFACTS_DIR), runId, 'report.jsonl');
  if (!existsSync(reportPath)) {
    console.error(`[benchmark] no file-mode report found at ${reportPath} (only supported for REPORTING_MODE=file)`);
    return 1;
  }
  const events = readFileSync(reportPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as ReportEvent);

  const durations = events
    .filter((event) => event.kind === 'test-result')
    .map((event) => event.payload.durationMs as number);

  if (durations.length === 0) {
    console.log('[benchmark] no test-result events found');
    return 0;
  }

  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const avg = total / durations.length;
  const min = Math.min(...durations);
  const max = Math.max(...durations);
  const reportSizeBytes = statSync(reportPath).size;

  console.log(`[benchmark] run ${runId}: ${durations.length} test(s)`);
  console.log(`  duration: total=${total}ms avg=${avg.toFixed(1)}ms min=${min}ms max=${max}ms`);
  console.log(`  report file size: ${reportSizeBytes} bytes`);
  return 0;
}
