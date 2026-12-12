/** Approved-origin allowlist so domain clients can't silently call unapproved hosts. */
export interface OriginAllowlist {
  isAllowed(url: string): boolean;
  assertAllowed(url: string): void;
}

export function createOriginAllowlist(allowedOrigins: readonly string[]): OriginAllowlist {
  const normalized = new Set(allowedOrigins.map((origin) => new URL(origin).origin));

  return {
    isAllowed(url: string): boolean {
      try {
        return normalized.has(new URL(url).origin);
      } catch {
        return false;
      }
    },
    assertAllowed(url: string): void {
      if (!this.isAllowed(url)) {
        throw new Error(`Origin not allowlisted for HTTP calls: ${url}`);
      }
    },
  };
}
