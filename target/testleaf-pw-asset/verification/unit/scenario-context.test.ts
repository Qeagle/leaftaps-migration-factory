import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ScenarioContext } from '../../src/fixtures/scenario-context';

interface State {
  organizationId: string;
  attempts: number;
}

describe('ScenarioContext', () => {
  it('returns values set by an earlier step', () => {
    const ctx = new ScenarioContext<State>();
    ctx.set('organizationId', 'org-1');
    assert.equal(ctx.get('organizationId'), 'org-1');
    assert.equal(ctx.has('attempts'), false);
  });

  it('fails explicitly when a step reads a value nothing has set', () => {
    const ctx = new ScenarioContext<State>();
    assert.throws(() => ctx.get('attempts'), /no value for "attempts"/);
  });
});
