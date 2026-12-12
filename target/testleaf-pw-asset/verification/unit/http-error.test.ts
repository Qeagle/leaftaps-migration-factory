import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, isHttpError } from '../../src/core/http';

describe('HttpError', () => {
  it('preserves status/url/method/body for negative-case assertions', () => {
    const error = new HttpError({ status: 404, url: '/api/organizations/x', method: 'GET', body: { error: 'not found' } });
    assert.equal(error.status, 404);
    assert.equal(error.url, '/api/organizations/x');
    assert.equal(error.method, 'GET');
    assert.deepEqual(error.body, { error: 'not found' });
    assert.ok(isHttpError(error));
  });

  it('is not mistaken for a plain Error', () => {
    assert.equal(isHttpError(new Error('plain')), false);
  });
});
