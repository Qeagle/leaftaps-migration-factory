import { execFileSync } from 'node:child_process';
import type { ParsedArgs } from './args';
import { stringFlag } from './args';

/**
 * Merges local blob-report artifacts offline using the project's merge config,
 * which must exclude the live framework reporter so merging never re-emits
 * remote reporting events.
 */
export async function mergeReports(args: ParsedArgs): Promise<number> {
  const blobReportDir = args.positional[0] ?? 'blob-report';
  const config = stringFlag(args, 'config', 'playwright.merge.config.ts');
  console.log(`[merge-reports] merging blob reports from "${blobReportDir}" using ${config}`);
  execFileSync('npx', ['playwright', 'merge-reports', '--config', config, blobReportDir], {
    stdio: 'inherit',
  });
  return 0;
}
