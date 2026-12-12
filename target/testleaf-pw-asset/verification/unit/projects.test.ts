import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProjects } from '../../src/config/projects';

describe('buildProjects', () => {
  it('builds chrome + edge browser projects and a browser-free api project', () => {
    const projects = buildProjects({ baseURL: 'https://app.example.com' });
    assert.deepEqual(projects.map((project) => project.name), ['chrome', 'edge', 'api']);

    const [chrome, edge, api] = projects;
    assert.equal(chrome?.use?.channel, 'chrome');
    assert.equal(edge?.use?.channel, 'msedge');
    assert.equal(api?.use?.channel, undefined);
    assert.equal(api?.use?.baseURL, 'https://app.example.com');
  });

  it('matches hand-written and playwright-bdd generated specs per layer', () => {
    const [chrome, , api] = buildProjects({ baseURL: 'https://app.example.com' });
    assert.deepEqual(chrome?.testMatch, ['web/**/*.spec.ts', 'web/**/*.spec.js', 'flows/**/*.spec.ts', 'flows/**/*.spec.js']);
    assert.deepEqual(api?.testMatch, ['api/**/*.spec.ts', 'api/**/*.spec.js']);
  });

  it('fails explicitly for an unknown device', () => {
    assert.throws(
      () => buildProjects({ baseURL: 'https://app.example.com', browsers: [{ name: 'x', device: 'No Such Device' }] }),
      /Unknown Playwright device "No Such Device"/,
    );
  });
});
