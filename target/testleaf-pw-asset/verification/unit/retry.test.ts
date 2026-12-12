import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { retrySafeGet } from '../../src/core/http';

describe('retrySafeGet', () => {
  it('returns the result once the operation succeeds', async () => {
    let attempts = 0;
    const result = await retrySafeGet(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new Error('transient');
      }
      return 'ok';
    }, { maxAttempts: 5, backoffMs: 1 });

    assert.equal(result, 'ok');
    assert.equal(attempts, 3);
  });

  it('throws the last error once maxAttempts is exhausted', async () => {
    let attempts = 0;
    await assert.rejects(
      () => retrySafeGet(async () => {
        attempts += 1;
        throw new Error('always fails');
      }, { maxAttempts: 3, backoffMs: 1 }),
      /always fails/,
    );
    assert.equal(attempts, 3);
  });

  it('stops early when shouldRetry returns false', async () => {
    let attempts = 0;
    await assert.rejects(
      () => retrySafeGet(async () => {
        attempts += 1;
        throw new Error('non-retryable');
      }, { maxAttempts: 5, backoffMs: 1, shouldRetry: () => false }),
      /non-retryable/,
    );
    assert.equal(attempts, 1);
  });
});
