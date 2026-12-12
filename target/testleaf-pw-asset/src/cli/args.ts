export interface ParsedArgs {
  positional: string[];
  flags: Map<string, string | true>;
}

/** Minimal `--flag value` / `--flag=value` / `--switch` parser for the pw-asset CLI. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const [name, inlineValue] = arg.slice(2).split('=', 2) as [string, string | undefined];
    if (inlineValue !== undefined) {
      flags.set(name, inlineValue);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(name, next);
      index += 1;
    } else {
      flags.set(name, true);
    }
  }
  return { positional, flags };
}

export function stringFlag(args: ParsedArgs, name: string, fallback: string): string {
  const value = args.flags.get(name);
  return typeof value === 'string' ? value : fallback;
}

export function listFlag(args: ParsedArgs, name: string, fallback: readonly string[]): string[] {
  const value = args.flags.get(name);
  return typeof value === 'string' ? value.split(',').map((item) => item.trim()).filter(Boolean) : [...fallback];
}
