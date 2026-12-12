import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listFlag, parseArgs, stringFlag } from '../../src/cli/args';

describe('parseArgs', () => {
  it('separates positionals, valued flags and switches', () => {
    const args = parseArgs(['run-1', '--artifacts-dir', 'out', '--classification-tags=smoke,regression', '--skip-bddgen']);
    assert.deepEqual(args.positional, ['run-1']);
    assert.equal(stringFlag(args, 'artifacts-dir', '.artifacts'), 'out');
    assert.deepEqual(listFlag(args, 'classification-tags', []), ['smoke', 'regression']);
    assert.equal(args.flags.get('skip-bddgen'), true);
  });

  it('falls back to defaults for absent flags', () => {
    const args = parseArgs([]);
    assert.equal(stringFlag(args, 'artifacts-dir', '.artifacts'), '.artifacts');
    assert.deepEqual(listFlag(args, 'classification-tags', ['smoke']), ['smoke']);
  });
});
