import { config } from 'dotenv';

/**
 * Loads .env into process.env exactly once per process. Safe to import from
 * multiple entry points (playwright.config.ts, tool scripts) — dotenv is a
 * no-op if a variable is already set or .env doesn't exist (e.g. real CI,
 * which supplies env vars directly).
 */
let loaded = false;

export function loadDotenv(): void {
  if (loaded) {
    return;
  }
  // quiet: true suppresses dotenv's promotional console banner (not an error/log we want in CI output or tool scripts that parse stdout).
  config({ quiet: true });
  loaded = true;
}
