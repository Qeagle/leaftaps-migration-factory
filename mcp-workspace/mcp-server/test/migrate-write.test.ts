import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Config } from "../src/config.js";
import { onlyInserts } from "../src/migrate/convert.js";
import { registerMigrateTest } from "../src/tools/migrateTest.js";
import { copyMigrateTarget, FIXTURE } from "./helpers.js";

const FEATURE = "features/web/leads/tc-001.feature";
const CREATED = [FEATURE, "src/domains/leads/pages/my-leads.page.ts", "steps/leads/crm-home.steps.ts", "steps/leads/my-leads.steps.ts", "steps/support/legacy-values.ts"];
const UPDATED = ["src/domains/leads/leads.fixture.ts", "src/fixtures/scenario-state.ts", "steps/leads/create-lead.steps.ts"];

/** A real MCP client and server over an in-memory link, with a framework-shaped target. */
async function rig() {
  const targetDir = copyMigrateTarget();
  const runsDir = mkdtempSync(path.join(os.tmpdir(), "mf-runs-"));
  const config: Config = { legacyDir: FIXTURE, targetDir, runsDir, limits: { runTimeoutMs: 1, bddgenTimeoutMs: 1, interRunDelayMs: 0, killGraceMs: 1 } };
  const before = new Map(UPDATED.map((f) => [f, readFileSync(path.join(targetDir, f), "utf8")]));
  const server = new McpServer({ name: "test-server", version: "0.0.0" });
  registerMigrateTest(server, config);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const call = async (args: Record<string, unknown>) => {
    const r = await client.callTool({ name: "migrate_test", arguments: { test: "TC001", ...args } });
    return { isError: r.isError === true, s: r.structuredContent as Record<string, unknown> | undefined, text: (r.content as Array<{ text: string }>)[0]!.text };
  };
  const read = (f: string) => readFileSync(path.join(targetDir, f), "utf8");
  const audit = () =>
    existsSync(path.join(runsDir, "audit.log"))
      ? readFileSync(path.join(runsDir, "audit.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>)
      : [];
  const close = async () => {
    await client.close();
    await server.close();
    rmSync(targetDir, { recursive: true, force: true });
    rmSync(runsDir, { recursive: true, force: true });
  };
  return { call, read, audit, close, targetDir, before };
}

describe("migrate_test write", () => {
  it("previews by default: lists new files and additions, and writes nothing", async () => {
    const r = await rig();
    try {
      const { s } = await r.call({});
      assert.equal(s!.written, false);
      assert.deepEqual((s!.created as Array<{ path: string }>).map((c) => c.path), CREATED);
      assert.deepEqual((s!.updated as Array<{ path: string }>).map((u) => u.path), UPDATED);
      for (const f of CREATED) assert.ok(!existsSync(path.join(r.targetDir, f)), f);
      for (const f of UPDATED) assert.equal(r.read(f), r.before.get(f));
      assert.deepEqual(r.audit(), []);
    } finally {
      await r.close();
    }
  });

  it("with write=true creates the new files, only inserts into existing ones, and audits it", async () => {
    const r = await rig();
    try {
      const { isError, s } = await r.call({ write: true });
      assert.equal(isError, false);
      assert.equal(s!.written, true);
      for (const f of CREATED) assert.ok(existsSync(path.join(r.targetDir, f)), f);
      for (const f of UPDATED) {
        assert.notEqual(r.read(f), r.before.get(f), `${f} got its additions`);
        assert.ok(onlyInserts(r.before.get(f)!, r.read(f)), `${f} only gained text`);
      }
      assert.deepEqual(r.audit().map((a) => [a.tool, a.test, a.decision, a.created, a.updated]), [["migrate_test", "TC001", "written", CREATED, UPDATED]]);
    } finally {
      await r.close();
    }
  });

  it("refuses an already migrated test and changes nothing more", async () => {
    const r = await rig();
    try {
      await r.call({ write: true });
      const snapshot = UPDATED.map((f) => r.read(f));
      const again = await r.call({ write: true });
      assert.equal(again.isError, true);
      assert.match(again.text, /already exists|already migrated/);
      assert.deepEqual(UPDATED.map((f) => r.read(f)), snapshot);
      assert.equal(r.audit().length, 1, "the refused call wrote nothing and audited nothing");
    } finally {
      await r.close();
    }
  });

  it("never overwrites a feature file that exists, and then writes nothing at all", async () => {
    const r = await rig();
    try {
      writeFileSync(path.join(r.targetDir, FEATURE), "Feature: written by hand\n");
      const { isError, text } = await r.call({ write: true });
      assert.equal(isError, true);
      assert.match(text, /already exists/);
      assert.equal(r.read(FEATURE), "Feature: written by hand\n");
      for (const f of CREATED.slice(1)) assert.ok(!existsSync(path.join(r.targetDir, f)), f);
      for (const f of UPDATED) assert.equal(r.read(f), r.before.get(f));
      assert.deepEqual(r.audit(), []);
    } finally {
      await r.close();
    }
  });
});
