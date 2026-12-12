import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';

export const ASSET_ROOT = path.resolve(__dirname, '..', '..');

export interface FixtureProject {
  dir: string;
  write(relativePath: string, content: string): void;
  remove(relativePath: string): void;
  dispose(): void;
}

/**
 * A throwaway consumption-style project in the OS temp dir that shares this
 * repo's node_modules (via symlink/junction), so real Playwright runs can be
 * driven against it without installing anything or touching the repo.
 */
export function createFixtureProject(files: Record<string, string>): FixtureProject {
  const dir = mkdtempSync(path.join(tmpdir(), 'pw-asset-project-'));
  symlinkSync(path.join(ASSET_ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'junction');

  const write = (relativePath: string, content: string): void => {
    const target = path.join(dir, relativePath);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };

  write('package.json', JSON.stringify({ name: 'pw-asset-fixture-project', private: true }));
  for (const [relativePath, content] of Object.entries(files)) {
    write(relativePath, content);
  }

  return {
    dir,
    write,
    remove: (relativePath) => rmSync(path.join(dir, relativePath), { force: true }),
    dispose: () => rmSync(dir, { recursive: true, force: true }),
  };
}
