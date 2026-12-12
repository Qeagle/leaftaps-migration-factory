import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createOriginAllowlist } from '../../src/core/http';

describe('origin-allowlist', () => {
  it('allows exact-origin matches regardless of path', () => {
    const allowlist = createOriginAllowlist(['https://api.example.com']);
    assert.equal(allowlist.isAllowed('https://api.example.com/v1/organizations'), true);
  });

  it('rejects different origins', () => {
    const allowlist = createOriginAllowlist(['https://api.example.com']);
    assert.equal(allowlist.isAllowed('https://evil.example.com/v1/organizations'), false);
  });

  it('rejects malformed URLs instead of throwing', () => {
    const allowlist = createOriginAllowlist(['https://api.example.com']);
    assert.equal(allowlist.isAllowed('not a url'), false);
  });

  it('assertAllowed throws a clear error for disallowed origins', () => {
    const allowlist = createOriginAllowlist(['https://api.example.com']);
    assert.throws(() => allowlist.assertAllowed('https://evil.example.com'), /not allowlisted/);
  });
});
