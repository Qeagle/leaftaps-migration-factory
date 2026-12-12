import { chromium } from '@playwright/test';
import { parseBaseEnv } from '../config/env-schema';
import { resolveReportingConfig } from '../config/reporting';

export interface PreflightTarget {
  /** One-line description printed on success, e.g. "ENV=qa, RUN_CONTEXT=local". */
  summary: string;
  /** Application base URL to probe; omit to skip the reachability check. */
  appBaseUrl?: string;
  /** True for runs against a local fake app, where the URL isn't up until globalSetup runs. */
  skipReachability?: boolean;
}

export interface PreflightOptions {
  /** Validates the project's configuration; must throw on invalid config. */
  loadConfiguration: () => PreflightTarget;
  /** Default: chrome, msedge */
  browserChannels?: readonly string[];
  reachabilityTimeoutMs?: number;
}

async function checkBrowserChannel(channel: string): Promise<string | undefined> {
  try {
    const browser = await chromium.launch({ channel });
    await browser.close();
    return undefined;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return `browser channel "${channel}" is not available (${message}) — run "npx playwright install ${channel}"`;
  }
}

async function checkAppReachability(baseUrl: string, timeoutMs: number): Promise<string | undefined> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    await fetch(baseUrl, { signal: controller.signal }).finally(() => clearTimeout(timeout));
    return undefined;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return `application base URL ${baseUrl} is not reachable (${message})`;
  }
}

function printResults(failures: string[], warnings: string[]): void {
  if (warnings.length > 0) {
    console.warn(`[preflight] WARNINGS:\n${warnings.map((warning) => `  - ${warning}`).join('\n')}`);
  }
  if (failures.length > 0) {
    console.error(`[preflight] FAILED:\n${failures.map((failure) => `  - ${failure}`).join('\n')}`);
  } else {
    console.log('[preflight] all required checks passed');
  }
}

/**
 * Validates configuration, browser availability and (as a warning only)
 * application reachability before a run. Resolves true when every required
 * check passed.
 */
export async function runPreflight(options: PreflightOptions): Promise<boolean> {
  const failures: string[] = [];
  const warnings: string[] = [];
  const browserChannels = options.browserChannels ?? ['chrome', 'msedge'];

  let target: PreflightTarget;
  try {
    target = options.loadConfiguration();
    resolveReportingConfig(parseBaseEnv());
    console.log(`[preflight] environment configuration OK (${target.summary})`);
  } catch (error) {
    failures.push(`environment configuration invalid: ${error instanceof Error ? error.message : String(error)}`);
    printResults(failures, warnings);
    return false;
  }

  const browserResults = await Promise.all(browserChannels.map(checkBrowserChannel));
  for (const result of browserResults) {
    if (result) {
      failures.push(result);
    }
  }
  if (browserResults.every((result) => !result)) {
    console.log(`[preflight] browser channels available: ${browserChannels.join(', ')}`);
  }

  if (target.appBaseUrl && !target.skipReachability) {
    const reachability = await checkAppReachability(target.appBaseUrl, options.reachabilityTimeoutMs ?? 5_000);
    if (reachability) {
      warnings.push(reachability);
    } else {
      console.log(`[preflight] application base URL reachable: ${target.appBaseUrl}`);
    }
  }

  printResults(failures, warnings);
  return failures.length === 0;
}
