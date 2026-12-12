// Fake `playwright test` for tests. It writes the same files the real CLI would
// (JSON report in the shape captured from Playwright 1.65, an html folder, artifacts)
// and records how it was invoked. Mode per repetition comes from <cwd>/.fake-pw.json:
//   { "runs": ["pass", "fail", ...], "default": "pass" }
// modes: pass | fail | flaky | nomatch | crash | hang | slow
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const args = process.argv.slice(2);
const opt = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : ""; };
const output = opt("output");
const iteration = Number(/run-(\d+)/.exec(output)?.[1] ?? 1);
let control = {};
try { control = JSON.parse(fs.readFileSync(path.join(process.cwd(), ".fake-pw.json"), "utf8")); } catch {}
const mode = (control.runs && control.runs[iteration - 1]) || control.default || "pass";
const runDir = path.dirname(output);
fs.mkdirSync(runDir, { recursive: true });

const invocation = {
  mode, iteration, args, cwd: process.cwd(),
  env_names: Object.keys(process.env).sort(),
  env: Object.fromEntries(["HEADLESS", "SLOW_MO", "DATA_PREFIX", "PLAYWRIGHT_HTML_OPEN", "PLAYWRIGHT_JSON_OUTPUT_FILE", "PLAYWRIGHT_HTML_REPORT"].map((k) => [k, process.env[k]])),
  pid: process.pid,
};
const writeInvocation = () => fs.writeFileSync(path.join(runDir, "invocation.json"), JSON.stringify(invocation, null, 2));
writeInvocation();

function writeReport(sample, exitCode) {
  const text = fs.readFileSync(path.join(process.cwd(), "_samples", `${sample}.json`), "utf8")
    .split("/work/pw/out/artifacts").join(output)
    .split("/work/pw").join(process.cwd());
  fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, text);
  for (const m of text.matchAll(/"path": "([^"]+)"/g)) {
    if (m[1].startsWith(output)) { fs.mkdirSync(path.dirname(m[1]), { recursive: true }); fs.writeFileSync(m[1], "x"); }
  }
  fs.mkdirSync(process.env.PLAYWRIGHT_HTML_REPORT, { recursive: true });
  fs.writeFileSync(path.join(process.env.PLAYWRIGHT_HTML_REPORT, "index.html"), "<html></html>");
  console.log(`fake playwright: ${sample} (exit ${exitCode})`);
  process.exit(exitCode);
}

switch (mode) {
  case "pass": writeReport("pass", 0); break;
  case "fail": writeReport("fail", 1); break;
  case "flaky": writeReport("flaky", 0); break;
  case "nomatch": writeReport("nomatch", 1); break;
  case "crash":
    console.error(`Error: browser launch failed (password was ${process.env.DEMO_APP_PASSWORD})`);
    process.exit(2);
    break;
  case "slow": setTimeout(() => writeReport("pass", 0), 1200); break;
  case "hang": {
    // A grandchild in the same process group stands in for the browser; ignore SIGTERM to force the SIGKILL path.
    const kid = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    invocation.grandchild_pid = kid.pid;
    writeInvocation();
    process.on("SIGTERM", () => {});
    console.log("fake playwright: hanging");
    setInterval(() => {}, 1000);
    break;
  }
  default: process.exit(3);
}
