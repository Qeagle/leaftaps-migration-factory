// Fake `bddgen` for tests: behaviour comes from <cwd>/.fake-pw.json ({ "bddgen": "ok" | "fail" }).
const fs = require("fs");
const path = require("path");
let control = {};
try { control = JSON.parse(fs.readFileSync(path.join(process.cwd(), ".fake-pw.json"), "utf8")); } catch {}
fs.mkdirSync(path.join(process.cwd(), ".features-gen"), { recursive: true });
if (control.bddgen === "fail") {
  console.error("Error: Cannot parse feature file features/web/leads/broken.feature");
  process.exit(1);
}
console.log("bddgen: generated 2 spec files");
