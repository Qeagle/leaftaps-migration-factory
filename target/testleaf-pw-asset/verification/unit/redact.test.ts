import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../../src/core/observability';

describe('redact', () => {
  it('masks sensitive keys at the top level', () => {
    const result = redact({ password: 'secret', username: 'alice' });
    assert.equal(result.password, '[REDACTED]');
    assert.equal(result.username, 'alice');
  });

  it('masks sensitive keys in nested objects and arrays', () => {
    const result = redact({
      nested: { token: 'abc123', ok: 'visible' },
      list: [{ apiKey: 'xyz' }, { safe: 'value' }],
    });
    assert.equal(result.nested.token, '[REDACTED]');
    assert.equal(result.nested.ok, 'visible');
    const [first, second] = result.list;
    assert.equal(first?.apiKey, '[REDACTED]');
    assert.equal(second?.safe, 'value');
  });

  it('is case-insensitive and matches partial key names', () => {
    const result = redact({ Authorization: 'Bearer xyz', myApiKey: 'k' });
    assert.equal(result.Authorization, '[REDACTED]');
    assert.equal(result.myApiKey, '[REDACTED]');
  });

  it('leaves primitives untouched', () => {
    assert.equal(redact('plain string' as unknown as Record<string, unknown>), 'plain string');
    assert.equal(redact(42 as unknown as Record<string, unknown>), 42);
  });
});
