import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateUniqueName, generateUniqueSuffix } from '../../src/core/data';

describe('unique-id', () => {
  it('generates suffixes that are unique across many calls', () => {
    const suffixes = new Set(Array.from({ length: 1000 }, () => generateUniqueSuffix()));
    assert.equal(suffixes.size, 1000);
  });

  it('prefixes generated names as requested', () => {
    const name = generateUniqueName('org');
    assert.match(name, /^org-[a-f0-9]{12}$/);
  });
});
