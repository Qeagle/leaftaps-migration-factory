import { redact } from './redact';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LogFields {
  runId?: string;
  workerIndex?: number;
  testId?: string;
  correlationId?: string;
  [key: string]: unknown;
}

export interface LoggerOptions {
  minLevel: LogLevel;
  /** Injected sink (e.g. append-to-file); kept out of this module so it stays unit-testable. */
  fileSink?: (line: string) => void;
}

/** Structured JSON logger; every entry is redacted before it reaches any sink. */
export class Logger {
  constructor(
    private readonly options: LoggerOptions,
    private readonly baseFields: LogFields = {},
  ) {}

  child(fields: LogFields): Logger {
    return new Logger(this.options, { ...this.baseFields, ...fields });
  }

  debug(message: string, fields: LogFields = {}): void {
    this.write('debug', message, fields);
  }

  info(message: string, fields: LogFields = {}): void {
    this.write('info', message, fields);
  }

  warn(message: string, fields: LogFields = {}): void {
    this.write('warn', message, fields);
  }

  error(message: string, fields: LogFields = {}): void {
    this.write('error', message, fields);
  }

  private write(level: LogLevel, message: string, fields: LogFields): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.options.minLevel]) {
      return;
    }
    const entry = redact({
      timestamp: new Date().toISOString(),
      level,
      message,
      ...this.baseFields,
      ...fields,
    });
    const line = JSON.stringify(entry);
    // Structured logging is the intended console sink here, not incidental debug output.
    console.log(line);
    this.options.fileSink?.(line);
  }
}

export function createLogger(minLevel: LogLevel, fileSink?: (line: string) => void): Logger {
  return new Logger({ minLevel, fileSink });
}
