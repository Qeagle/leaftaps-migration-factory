import path from 'node:path';
import { tmpdir } from 'node:os';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { Outbox } from '../../src/reporting/outbox';
import type { OutboxEntry } from '../../src/reporting/outbox';

const tempRoot = mkdtempSync(path.join(tmpdir(), 'pw-asset-outbox-'));

function entry(kind: string, id: string): OutboxEntry {
  return { kind, payload: { executionId: 'e-1', id }, failedAt: '2026-09-18T00:00:00.000Z', reason: 'Error: 503' };
}

function newOutboxPath(): string {
  return path.join(mkdtempSync(path.join(tempRoot, 'run-')), 'nested', 'outbox.jsonl');
}

describe('Outbox', () => {
  after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('reads nothing before anything was outboxed', () => {
    const filePath = newOutboxPath();
    assert.deepEqual(new Outbox(filePath).readAll(), []);
    assert.equal(existsSync(filePath), false);
  });

  it('appends one JSON line per entry and reads them back in order', () => {
    const filePath = newOutboxPath();
    const outbox = new Outbox(filePath);
    outbox.append(entry('test-step', 'a'));
    outbox.append(entry('run-complete', 'b'));

    assert.deepEqual(outbox.readAll(), [entry('test-step', 'a'), entry('run-complete', 'b')]);
    assert.equal(readFileSync(filePath, 'utf8').split('\n').filter(Boolean).length, 2);
  });

  it('replaces the contents with only the given entries, leaving no temp file behind', () => {
    const filePath = newOutboxPath();
    const outbox = new Outbox(filePath);
    for (const id of ['a', 'b', 'c']) {
      outbox.append(entry('test-step', id));
    }

    outbox.replaceAll([entry('test-step', 'b')]);
    assert.deepEqual(outbox.readAll(), [entry('test-step', 'b')]);
    assert.deepEqual(readdirSync(path.dirname(filePath)), ['outbox.jsonl']);

    outbox.append(entry('run-complete', 'd'));
    assert.deepEqual(outbox.readAll(), [entry('test-step', 'b'), entry('run-complete', 'd')]);

    outbox.replaceAll([]);
    assert.deepEqual(outbox.readAll(), []);
  });
});
