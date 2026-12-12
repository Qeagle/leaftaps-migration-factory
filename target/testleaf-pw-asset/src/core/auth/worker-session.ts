import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AuthSession, LoginContract, LoginCredentials } from './login-contract';

export interface WorkerSessionOptions {
  /** Only 'disk' + runContext 'local' together actually persist to disk; every other combination is memory-only. */
  cacheMode: 'memory' | 'disk';
  runContext: 'local' | 'ci';
  diskCachePath: string;
}

/**
 * Caches one authenticated session per worker process for that worker's
 * lifetime (in-memory, the default and the only behavior honored in CI).
 * Local dev may additionally opt into a disk-cached session across reruns
 * (cacheMode 'disk' with runContext 'local').
 */
export class WorkerSessionManager {
  private cachedSession: AuthSession | undefined;

  constructor(
    private readonly loginContract: LoginContract,
    private readonly credentials: LoginCredentials,
    private readonly options: WorkerSessionOptions,
  ) {}

  async getSession(): Promise<AuthSession> {
    if (this.cachedSession) {
      return this.cachedSession;
    }

    const diskCacheEnabled = this.options.cacheMode === 'disk' && this.options.runContext === 'local';
    if (diskCacheEnabled) {
      const cached = this.readDiskCache();
      if (cached) {
        this.cachedSession = cached;
        return cached;
      }
    }

    const session = await this.loginContract.login(this.credentials);
    this.cachedSession = session;

    if (diskCacheEnabled) {
      this.writeDiskCache(session);
    }

    return session;
  }

  private readDiskCache(): AuthSession | undefined {
    if (!existsSync(this.options.diskCachePath)) {
      return undefined;
    }
    try {
      const raw = readFileSync(this.options.diskCachePath, 'utf8');
      return JSON.parse(raw) as AuthSession;
    } catch {
      return undefined;
    }
  }

  private writeDiskCache(session: AuthSession): void {
    mkdirSync(dirname(this.options.diskCachePath), { recursive: true });
    writeFileSync(this.options.diskCachePath, JSON.stringify(session), 'utf8');
  }
}
