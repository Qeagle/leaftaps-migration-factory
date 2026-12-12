import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadDotenv } from '../../src/config/load-dotenv';

describe('loadDotenv', () => {
  const originalCwd = process.cwd();
  const projectDir = mkdtempSync(path.join(tmpdir(), 'pw-asset-dotenv-'));

  before(() => {
    writeFileSync(path.join(projectDir, '.env'), 'PW_ASSET_TEST_FROM_FILE=file\nPW_ASSET_TEST_PRESET=file\n');
    process.env.PW_ASSET_TEST_PRESET = 'real-env';
    process.chdir(projectDir);
  });

  after(() => {
    process.chdir(originalCwd);
    delete process.env.PW_ASSET_TEST_FROM_FILE;
    delete process.env.PW_ASSET_TEST_PRESET;
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('loads .env from the working directory without overriding variables CI already set', () => {
    loadDotenv();
    assert.equal(process.env.PW_ASSET_TEST_FROM_FILE, 'file');
    assert.equal(process.env.PW_ASSET_TEST_PRESET, 'real-env');
  });

  it('reads .env only once per process, however many entry points call it', () => {
    writeFileSync(path.join(projectDir, '.env'), 'PW_ASSET_TEST_FROM_FILE=changed\nPW_ASSET_TEST_SECOND_LOAD=yes\n');
    loadDotenv();
    assert.equal(process.env.PW_ASSET_TEST_FROM_FILE, 'file');
    assert.equal(process.env.PW_ASSET_TEST_SECOND_LOAD, undefined);
  });
});
