#!/usr/bin/env node
import { parseArgs } from './args';
import type { ParsedArgs } from './args';
import { assertRunComplete } from './assert-run-complete';
import { benchmark } from './benchmark';
import { checkTestMetadata } from './check-test-metadata';
import { mergeReports } from './merge-reports';
import { replayReporting } from './replay-reporting';

const COMMANDS: Record<string, { run: (args: ParsedArgs) => Promise<number>; usage: string }> = {
  'check-test-metadata': {
    run: checkTestMetadata,
    usage: 'check-test-metadata [--classification-tags smoke,regression] [--skip-bddgen]',
  },
  'assert-run-complete': {
    run: assertRunComplete,
    usage: 'assert-run-complete <run-id> [--artifacts-dir .artifacts] [--skip-bddgen]',
  },
  'merge-reports': { run: mergeReports, usage: 'merge-reports [blob-report-dir] [--config playwright.merge.config.ts]' },
  'replay-reporting': { run: replayReporting, usage: 'replay-reporting <run-id> [--artifacts-dir .artifacts]' },
  benchmark: { run: benchmark, usage: 'benchmark <run-id> [--artifacts-dir .artifacts]' },
};

function printUsage(): void {
  console.log(`Usage: pw-asset <command> [options]\n\nCommands:\n${Object.values(COMMANDS).map((command) => `  ${command.usage}`).join('\n')}`);
}

async function main(): Promise<void> {
  const [commandName, ...rest] = process.argv.slice(2);
  const command = commandName ? COMMANDS[commandName] : undefined;
  if (!command) {
    printUsage();
    process.exitCode = commandName && commandName !== '--help' ? 1 : 0;
    return;
  }
  process.exitCode = await command.run(parseArgs(rest));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
