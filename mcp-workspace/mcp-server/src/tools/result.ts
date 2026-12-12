import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Compact JSON text plus structuredContent: small to read, typed for clients. */
export function ok(result: object): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: result as Record<string, unknown>,
  };
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
