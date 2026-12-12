import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { APIResponse } from '@playwright/test';
import { expectSuccessJson, isHttpError, readJsonResponse } from '../../src/core/http';

function fakeResponse(status: number, text: string, headers: Record<string, string> = {}): APIResponse {
  return {
    status: () => status,
    headers: () => headers,
    text: async () => text,
  } as unknown as APIResponse;
}

describe('readJsonResponse', () => {
  it('parses a JSON body and keeps status and headers', async () => {
    const response = await readJsonResponse(fakeResponse(201, '{"id":42}', { 'content-type': 'application/json' }));
    assert.deepEqual(response, { status: 201, headers: { 'content-type': 'application/json' }, body: { id: 42 } });
  });

  it('does not throw on error statuses, so negative cases can assert on them', async () => {
    const response = await readJsonResponse(fakeResponse(422, '{"error":"name is required"}'));
    assert.equal(response.status, 422);
    assert.deepEqual(response.body, { error: 'name is required' });
  });

  it('falls back to the raw text for non-JSON bodies and to null for empty ones', async () => {
    assert.equal((await readJsonResponse(fakeResponse(502, '<html>Bad Gateway</html>'))).body, '<html>Bad Gateway</html>');
    assert.equal((await readJsonResponse(fakeResponse(204, ''))).body, null);
  });
});

describe('expectSuccessJson', () => {
  it('returns the parsed body for any 2xx status', async () => {
    assert.deepEqual(await expectSuccessJson(fakeResponse(200, '{"ok":true}'), '/api/x', 'GET'), { ok: true });
    assert.equal(await expectSuccessJson(fakeResponse(204, ''), '/api/x', 'DELETE'), null);
  });

  for (const status of [199, 301, 404, 500]) {
    it(`throws an HttpError carrying the request and body for status ${status}`, async () => {
      await assert.rejects(
        () => expectSuccessJson(fakeResponse(status, '{"error":"nope"}'), '/api/organizations', 'POST'),
        (error: unknown) => {
          assert.ok(isHttpError(error));
          assert.equal(error.status, status);
          assert.equal(error.url, '/api/organizations');
          assert.equal(error.method, 'POST');
          assert.deepEqual(error.body, { error: 'nope' });
          return true;
        },
      );
    });
  }
});
