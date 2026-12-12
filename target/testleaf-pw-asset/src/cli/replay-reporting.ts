import { existsSync } from 'node:fs';
import path from 'node:path';
import { loadDotenv } from '../config/load-dotenv';
import { parseBaseEnv } from '../config/env-schema';
import { resolveReportingConfig } from '../config/reporting';
import { DEFAULT_ARTIFACTS_DIR } from '../core/runtime';
import { OUTBOX_ENDPOINTS, Outbox } from '../reporting/outbox';
import type { OutboxEntry } from '../reporting/outbox';
import type { ParsedArgs } from './args';
import { stringFlag } from './args';

/**
 * Resubmits unacknowledged reporting events persisted in `.artifacts/<run-id>/outbox.jsonl`,
 * removing each one Reporter Engine accepts. Run it only after the test run has finished.
 */

async function authenticate(baseUrl: string, username: string, password: string): Promise<string> {
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = (await response.json()) as { token?: string; error?: string };
  if (!response.ok || !body.token) {
    throw new Error(`Reporter Engine login failed: ${body.error ?? response.statusText}`);
  }
  return body.token;
}

function endpointForOutboxKind(kind: string): string | undefined {
  return Object.hasOwn(OUTBOX_ENDPOINTS, kind) ? OUTBOX_ENDPOINTS[kind as keyof typeof OUTBOX_ENDPOINTS] : undefined;
}

/** pw-asset 1.0.0 outboxed payloads without the run id, so Reporter Engine can't attribute them to a run. */
function hasRunId(payload: unknown): boolean {
  const body = payload as { executionId?: unknown; reportId?: unknown } | null;
  return typeof body?.executionId === 'string' || typeof body?.reportId === 'string';
}

export async function replayReporting(args: ParsedArgs): Promise<number> {
  const runId = args.positional[0];
  if (!runId) {
    console.error('[replay-reporting] usage: pw-asset replay-reporting <run-id> [--artifacts-dir .artifacts]');
    return 1;
  }

  loadDotenv();
  const reportingConfig = resolveReportingConfig(parseBaseEnv());
  if (reportingConfig.mode !== 'remote' || !reportingConfig.reporterEngine) {
    console.log('[replay-reporting] REPORTING_MODE is not "remote" — nothing to replay against Reporter Engine.');
    return 0;
  }

  const outboxPath = path.join(stringFlag(args, 'artifacts-dir', DEFAULT_ARTIFACTS_DIR), runId, 'outbox.jsonl');
  if (!existsSync(outboxPath)) {
    console.log(`[replay-reporting] no outbox found for run ${runId} — nothing to replay`);
    return 0;
  }

  const outbox = new Outbox(outboxPath);
  const entries = outbox.readAll();
  if (entries.length === 0) {
    console.log('[replay-reporting] outbox is empty');
    return 0;
  }

  const { baseUrl, username, password } = reportingConfig.reporterEngine;
  const token = await authenticate(baseUrl, username, password);

  const undelivered: OutboxEntry[] = [];
  let failed = 0;
  for (const entry of entries) {
    const endpoint = endpointForOutboxKind(entry.kind);
    if (!endpoint) {
      console.warn(`[replay-reporting] unknown outbox entry kind "${entry.kind}", skipping`);
      undelivered.push(entry);
      continue;
    }
    if (!hasRunId(entry.payload)) {
      console.warn(`[replay-reporting] ${entry.kind} entry has no executionId/reportId (written by pw-asset 1.0.0?) — it can't be attributed to a run, skipping`);
      undelivered.push(entry);
      continue;
    }
    try {
      const response = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(entry.payload),
      });
      if (!response.ok) {
        throw new Error(`status ${response.status}`);
      }
    } catch (error) {
      failed += 1;
      undelivered.push(entry);
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[replay-reporting] failed to replay ${entry.kind} (originally failed: ${entry.reason}): ${message}`);
    }
  }

  // Drop what was delivered, so re-running replay (e.g. after fixing a failure) doesn't resend it.
  const succeeded = entries.length - undelivered.length;
  if (succeeded > 0) {
    outbox.replaceAll(undelivered);
  }

  console.log(`[replay-reporting] replayed ${succeeded}/${entries.length} entries (${failed} still failing, ${undelivered.length} left in the outbox)`);
  return failed > 0 ? 1 : 0;
}
