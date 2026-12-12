import { loadDotenv } from '@testleaf/pw-asset/config';
import { runPreflight } from '@testleaf/pw-asset/tools';
import { parseRawEnv } from '../config/environment.schema';
import { resolveEnvironmentConfig } from '../config/environments';

loadDotenv();

/** Validates LeafTaps configuration, browser channels and (warning only) app reachability before a run. */
void runPreflight({
  loadConfiguration: () => {
    const rawEnv = parseRawEnv();
    const environment = resolveEnvironmentConfig(rawEnv);
    return {
      summary: `ENV=${rawEnv.ENV}, RUN_CONTEXT=${rawEnv.RUN_CONTEXT}`,
      appBaseUrl: environment.appBaseUrl,
    };
  },
  browserChannels: ['chrome', 'msedge'],
}).then((passed) => {
  process.exitCode = passed ? 0 : 1;
});
