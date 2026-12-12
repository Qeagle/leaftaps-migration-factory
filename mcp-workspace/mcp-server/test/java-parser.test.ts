import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { blankComments, findChains, parseJava, splitArgs } from "../src/parser/java.js";
import { FIXTURE } from "./helpers.js";

const tc001 = readFileSync(path.join(FIXTURE, "src/main/java/tests/TC001_CreateLead.java"), "utf8");

describe("java reader", () => {
  it("blanks comments but keeps strings and line numbers", () => {
    const src = 'int a; // x "y"\n/* multi\nline */ String s = "// not a comment";\n';
    const out = blankComments(src);
    assert.equal(out.split("\n").length, src.split("\n").length);
    assert.ok(out.includes('"// not a comment"'));
    assert.ok(!out.includes("multi"));
  });

  it("parses TC001: class, base class, annotated methods", () => {
    const f = parseJava("tests/TC001_CreateLead.java", tc001);
    assert.equal(f.packageName, "tests");
    const cls = f.classes[0]!;
    assert.equal(cls.name, "TC001_CreateLead");
    assert.equal(cls.extendsName, "TestNgHooks");
    assert.deepEqual(cls.methods.map((m) => m.name), ["setData", "createLead"]);
    const test = cls.methods.find((m) => m.name === "createLead")!;
    assert.deepEqual(test.annotations, [{ name: "Test", args: 'dataProvider="fetchData"' }]);
    assert.equal(test.params, "String companyName, String firstName, String lastName");
  });

  it("reads annotation arguments whole, even with a ')' inside a string", () => {
    const src = 'class P {\n  @When("Type company name as (.*)$")\n  @Deprecated\n  public P typeCompany(String c) {\n    return this;\n  }\n}\n';
    const [method] = parseJava("pages/P.java", src).classes[0]!.methods;
    assert.deepEqual(method!.annotations, [
      { name: "When", args: '"Type company name as (.*)$"' },
      { name: "Deprecated", args: "" },
    ]);
  });

  it("reads the fluent chain with file line numbers", () => {
    const f = parseJava("tests/TC001_CreateLead.java", tc001);
    const m = f.classes[0]!.methods.find((x) => x.name === "createLead")!;
    const chains = findChains(m.body, m.bodyStartLine);
    assert.equal(chains.length, 1);
    assert.deepEqual(chains[0]!.receiver, { kind: "new", type: "HomePage" });
    assert.deepEqual(chains[0]!.calls.map((c) => c.name), [
      "clickCRMSFA", "clickLeadsTab", "clickCreateLeadLink", "typeCompanyName", "typeFirstName", "typeLastName", "clickCreateLead", "verifyTitle",
    ]);
    const first = chains[0]!.calls[0]!;
    assert.equal(tc001.split("\n")[first.line - 1]!.trim(), ".clickCRMSFA()");
  });

  it("follows chains through typed variables", () => {
    const chains = findChains("Foo f = new Foo();\nf.a(1)\n .b(\"x,y\");", 10, new Map([["f", "Foo"]]));
    const v = chains.find((c) => c.receiver.kind === "var")!;
    assert.deepEqual(v.calls.map((c) => c.name), ["a", "b"]);
    assert.equal(v.calls[1]!.args, '"x,y"');
  });

  it("splits arguments on top-level commas only", () => {
    assert.deepEqual(splitArgs('a(1, 2), "x,y", z'), ["a(1, 2)", '"x,y"', "z"]);
  });
});
