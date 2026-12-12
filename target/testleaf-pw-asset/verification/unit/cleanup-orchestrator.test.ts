import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanupOrchestrator } from '../../src/core/data';

describe('cleanup-orchestrator', () => {
  it('runs tasks in LIFO order', async () => {
    const order: string[] = [];
    const orchestrator = createCleanupOrchestrator();
    orchestrator.register(async () => {
      order.push('first');
    });
    orchestrator.register(async () => {
      order.push('second');
    });
    orchestrator.register(async () => {
      order.push('third');
    });

    await orchestrator.runAll();

    assert.deepEqual(order, ['third', 'second', 'first']);
  });

  it('continues through failures and aggregates them', async () => {
    const order: string[] = [];
    const orchestrator = createCleanupOrchestrator();
    orchestrator.register(async () => {
      order.push('first');
    });
    orchestrator.register(async () => {
      order.push('second');
      throw new Error('boom');
    });
    orchestrator.register(async () => {
      order.push('third');
    });

    await assert.rejects(() => orchestrator.runAll(), (error: unknown) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors.length, 1);
      return true;
    });

    assert.deepEqual(order, ['third', 'second', 'first']);
  });

  it('clears tasks after running so a second runAll is a no-op', async () => {
    const calls: number[] = [];
    const orchestrator = createCleanupOrchestrator();
    orchestrator.register(async () => {
      calls.push(1);
    });
    await orchestrator.runAll();
    await orchestrator.runAll();
    assert.deepEqual(calls, [1]);
  });
});
