import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/core/observability';

function parsed(lines: string[]): Array<Record<string, unknown>> {
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('Logger', () => {
  let consoleLines: string[];

  beforeEach(() => {
    consoleLines = [];
    mock.method(console, 'log', (line: string) => {
      consoleLines.push(line);
    });
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it('drops entries below the minimum level', () => {
    const logger = createLogger('warn');
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');
    assert.deepEqual(parsed(consoleLines).map((entry) => entry.level), ['warn', 'error']);
  });

  it('writes the same structured JSON line to the console and the file sink', () => {
    const sinkLines: string[] = [];
    createLogger('debug', (line) => sinkLines.push(line)).info('hello', { testId: 't-1' });

    assert.deepEqual(sinkLines, consoleLines);
    const [entry] = parsed(sinkLines);
    assert.equal(entry?.level, 'info');
    assert.equal(entry?.message, 'hello');
    assert.equal(entry?.testId, 't-1');
    assert.ok(!Number.isNaN(Date.parse(String(entry?.timestamp))));
  });

  it('carries child fields into every entry, with per-call fields taking precedence', () => {
    const logger = createLogger('info').child({ runId: 'run-1', workerIndex: 0 }).child({ testId: 't-1' });
    logger.info('step', { testId: 't-override' });
    const [entry] = parsed(consoleLines);
    assert.equal(entry?.runId, 'run-1');
    assert.equal(entry?.workerIndex, 0);
    assert.equal(entry?.testId, 't-override');
  });

  it('redacts sensitive fields before they reach any sink', () => {
    const sinkLines: string[] = [];
    createLogger('info', (line) => sinkLines.push(line))
      .child({ authorization: 'Bearer abc' })
      .info('login', { password: 'hunter2', request: { apiKey: 'k', url: '/login' } });

    for (const line of [...consoleLines, ...sinkLines]) {
      assert.doesNotMatch(line, /hunter2|Bearer abc|"k"/);
    }
    const [entry] = parsed(sinkLines);
    assert.equal(entry?.password, '[REDACTED]');
    assert.equal(entry?.authorization, '[REDACTED]');
    assert.deepEqual(entry?.request, { apiKey: '[REDACTED]', url: '/login' });
  });
});
