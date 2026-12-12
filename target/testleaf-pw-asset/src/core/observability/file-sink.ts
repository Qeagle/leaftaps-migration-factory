import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Appends log lines to a file, creating parent directories as needed. */
export function createFileSink(filePath: string): (line: string) => void {
  mkdirSync(dirname(filePath), { recursive: true });
  return (line: string) => {
    appendFileSync(filePath, `${line}\n`, 'utf8');
  };
}
