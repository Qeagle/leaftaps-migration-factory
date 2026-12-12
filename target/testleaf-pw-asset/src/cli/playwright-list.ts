import { execFileSync } from 'node:child_process';

export interface JsonSpec {
  title: string;
  file: string;
  tags?: string[];
  tests: Array<{ projectName: string }>;
}

export interface JsonSuite {
  suites?: JsonSuite[];
  specs?: JsonSpec[];
}

export interface JsonReport {
  suites: JsonSuite[];
}

export function collectSpecs(suite: JsonSuite, specs: JsonSpec[] = []): JsonSpec[] {
  for (const nested of suite.suites ?? []) {
    collectSpecs(nested, specs);
  }
  specs.push(...(suite.specs ?? []));
  return specs;
}

/**
 * Lists the test inventory as Playwright JSON. For BDD projects the
 * `.feature` files must be compiled first, so `bddgen` runs unless skipped.
 */
export function listTestInventory(options: { runBddgen: boolean }): JsonReport {
  if (options.runBddgen) {
    execFileSync('npx', ['bddgen'], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const output = execFileSync('npx', ['playwright', 'test', '--list', '--reporter=json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(output) as JsonReport;
}
