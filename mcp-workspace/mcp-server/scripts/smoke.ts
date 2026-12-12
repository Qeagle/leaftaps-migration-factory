/**
 * Smoke check against the REAL legacy project, launching the server the way
 * .mcp.json does: working directory = the workspace, relative LEGACY_DIR.
 *
 *   npm run smoke            # from mcp-server/
 *
 * Prints the tool list and a one-line summary of each step-1 tool.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = path.resolve(serverRoot, "..");

const transport = new StdioClientTransport({
  command: path.join(serverRoot, "node_modules/.bin/tsx"),
  args: ["mcp-server/src/index.ts"],
  cwd: workspace,
  env: { ...getDefaultEnvironment(), LEGACY_DIR: "legacy", TARGET_DIR: "target/leaftaps-pw-framework" },
  stderr: "pipe",
});
transport.stderr?.on("data", (d: Buffer) => process.stdout.write(`[server stderr] ${d}`));

const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(transport);
try {
  const { tools } = await client.listTools();
  console.log("tools:", tools.map((t) => t.name).join(", "));

  const list = await client.callTool({ name: "list_suite", arguments: {} });
  const s = list.structuredContent as { totals: unknown; tests: Array<{ id: string; band: string }> };
  console.log("list_suite:", JSON.stringify(s.totals), s.tests.map((t) => `${t.id}:${t.band}`).join(" "), `(${JSON.stringify(s).length} bytes)`);

  const analysis = await client.callTool({ name: "analyze_test", arguments: { test: "TC001" } });
  const a = analysis.structuredContent as { summary: string };
  console.log("analyze_test:", a.summary, `(${JSON.stringify(a).length} bytes)`);
} finally {
  await client.close();
}
