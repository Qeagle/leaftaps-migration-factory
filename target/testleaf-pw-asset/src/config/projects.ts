import { devices } from '@playwright/test';
import type { PlaywrightTestOptions, PlaywrightWorkerOptions, Project } from '@playwright/test';

/** A project carrying Playwright's built-in `use` options (channel, baseURL, viewport, ...). */
export type FrameworkProject = Project<PlaywrightTestOptions, PlaywrightWorkerOptions>;

export interface BrowserTarget {
  /** Playwright project name, e.g. 'chrome'. */
  name: string;
  /** Key into Playwright's `devices` registry, e.g. 'Desktop Chrome'. */
  device: string;
  /** Branded browser channel, e.g. 'chrome' or 'msedge'. */
  channel?: string;
}

export const DEFAULT_BROWSERS: readonly BrowserTarget[] = [
  { name: 'chrome', device: 'Desktop Chrome', channel: 'chrome' },
  { name: 'edge', device: 'Desktop Edge', channel: 'msedge' },
];

/** Matches hand-written specs and playwright-bdd generated `*.feature.spec.js` files. */
export const DEFAULT_SPEC_FILE_GLOBS: readonly string[] = ['*.spec.ts', '*.spec.js'];

export interface BuildProjectsOptions {
  baseURL: string;
  /** Top-level folders (under testDir) run on every browser. Default: web, flows. */
  browserLayers?: readonly string[];
  /** Top-level folders run once without a browser. Default: api. */
  apiLayers?: readonly string[];
  browsers?: readonly BrowserTarget[];
  apiProjectName?: string;
  specFileGlobs?: readonly string[];
}

/**
 * Browser projects run the browser layers (web + flows); the api project runs
 * once with no browser. String patterns are matched against the full
 * discovered file path (Playwright does NOT match testMatch against a path
 * relative to testDir), so these use globs rather than anchored regexes.
 */
export function buildProjects(options: BuildProjectsOptions): FrameworkProject[] {
  const globs = options.specFileGlobs ?? DEFAULT_SPEC_FILE_GLOBS;
  const matchLayers = (layers: readonly string[]): string[] =>
    layers.flatMap((layer) => globs.map((glob) => `${layer}/**/${glob}`));

  const browserMatch = matchLayers(options.browserLayers ?? ['web', 'flows']);
  const apiMatch = matchLayers(options.apiLayers ?? ['api']);

  const browserProjects = (options.browsers ?? DEFAULT_BROWSERS).map((browser): FrameworkProject => {
    const device = devices[browser.device];
    if (!device) {
      throw new Error(`Unknown Playwright device "${browser.device}" for project "${browser.name}".`);
    }
    return {
      name: browser.name,
      testMatch: browserMatch,
      use: {
        ...device,
        ...(browser.channel ? { channel: browser.channel } : {}),
        baseURL: options.baseURL,
      },
    };
  });

  return [
    ...browserProjects,
    {
      name: options.apiProjectName ?? 'api',
      testMatch: apiMatch,
      use: {
        baseURL: options.baseURL,
      },
    },
  ];
}
