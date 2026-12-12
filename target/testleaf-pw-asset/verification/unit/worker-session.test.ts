import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { WorkerSessionManager, findCookie } from '../../src/core/auth';
import type { AuthSession, LoginContract, LoginCredentials, WorkerSessionOptions } from '../../src/core/auth';

const CREDENTIALS: LoginCredentials = { username: 'qa-user', password: 'secret' };
const tempRoot = mkdtempSync(path.join(tmpdir(), 'pw-asset-session-'));

function session(value: string): AuthSession {
  return {
    storageState: {
      cookies: [{ name: 'sid', value, domain: 'app.example.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' }],
      origins: [],
    },
    authenticatedAt: '2026-09-18T00:00:00.000Z',
  };
}

function countingLogin(...sessions: AuthSession[]): LoginContract & { calls: LoginCredentials[] } {
  const calls: LoginCredentials[] = [];
  return {
    calls,
    async login(credentials) {
      calls.push(credentials);
      const next = sessions[calls.length - 1];
      if (!next) {
        throw new Error('unexpected extra login');
      }
      return next;
    },
  };
}

function options(overrides: Partial<WorkerSessionOptions> = {}): WorkerSessionOptions {
  return {
    cacheMode: 'memory',
    runContext: 'local',
    diskCachePath: path.join(mkdtempSync(path.join(tempRoot, 'case-')), '.auth', 'dev.session.json'),
    ...overrides,
  };
}

describe('WorkerSessionManager', () => {
  after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('logs in once with the configured credentials and reuses the session for the worker lifetime', async () => {
    const login = countingLogin(session('a'));
    const manager = new WorkerSessionManager(login, CREDENTIALS, options());

    const first = await manager.getSession();
    const second = await manager.getSession();

    assert.equal(first, second);
    assert.deepEqual(login.calls, [CREDENTIALS]);
  });

  it('never touches disk in memory mode', async () => {
    const opts = options({ cacheMode: 'memory' });
    await new WorkerSessionManager(countingLogin(session('a')), CREDENTIALS, opts).getSession();
    assert.equal(existsSync(opts.diskCachePath), false);
  });

  it('ignores disk caching in CI even when cacheMode is disk', async () => {
    const opts = options({ cacheMode: 'disk', runContext: 'ci' });
    await new WorkerSessionManager(countingLogin(session('a')), CREDENTIALS, opts).getSession();
    assert.equal(existsSync(opts.diskCachePath), false);
  });

  it('persists the session locally in disk mode and reuses it across workers without logging in again', async () => {
    const opts = options({ cacheMode: 'disk', runContext: 'local' });
    await new WorkerSessionManager(countingLogin(session('from-login')), CREDENTIALS, opts).getSession();
    assert.deepEqual(JSON.parse(readFileSync(opts.diskCachePath, 'utf8')), session('from-login'));

    const secondWorkerLogin = countingLogin();
    const reused = await new WorkerSessionManager(secondWorkerLogin, CREDENTIALS, opts).getSession();
    assert.deepEqual(reused, session('from-login'));
    assert.equal(secondWorkerLogin.calls.length, 0);
  });

  it('falls back to a fresh login and rewrites the cache when the disk cache is corrupt', async () => {
    const opts = options({ cacheMode: 'disk', runContext: 'local' });
    await new WorkerSessionManager(countingLogin(session('old')), CREDENTIALS, opts).getSession();
    writeFileSync(opts.diskCachePath, '{ not json', 'utf8');

    const login = countingLogin(session('fresh'));
    const result = await new WorkerSessionManager(login, CREDENTIALS, opts).getSession();

    assert.deepEqual(result, session('fresh'));
    assert.equal(login.calls.length, 1);
    assert.deepEqual(JSON.parse(readFileSync(opts.diskCachePath, 'utf8')), session('fresh'));
  });

  it('does not cache a failed login, so the next test in the worker retries it', async () => {
    let attempts = 0;
    const flakyLogin: LoginContract = {
      async login() {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('login page timed out');
        }
        return session('second-try');
      },
    };
    const manager = new WorkerSessionManager(flakyLogin, CREDENTIALS, options());

    await assert.rejects(() => manager.getSession(), /login page timed out/);
    assert.deepEqual(await manager.getSession(), session('second-try'));
    assert.equal(attempts, 2);
  });
});

describe('findCookie', () => {
  it('finds a cookie by exact name and returns undefined otherwise', () => {
    const state = session('abc').storageState;
    assert.equal(findCookie(state, 'sid')?.value, 'abc');
    assert.equal(findCookie(state, 'SID'), undefined);
  });
});
