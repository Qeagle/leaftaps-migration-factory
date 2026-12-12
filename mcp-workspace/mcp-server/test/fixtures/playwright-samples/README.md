Real `playwright test --reporter=json` output, captured from @playwright/test 1.65.2 with the exact flags
`run_playwright` uses (`--project=chrome --grep=... --retries=0 --reporter=list,json,html --output=...`).

- `pass.json`, `fail.json`, `flaky.json`, `nomatch.json`: unmodified apart from the machine path, rewritten to `/work/pw`.
- Exit codes seen: pass 0, fail 1, flaky 0 (passed on retry), nomatch 1 (`Error: No tests found`, JSON still written).
- `pass.json`: the `attachments` list was replaced with a screenshot, a video and a trace in Playwright's documented
  attachment shape (`name`, `contentType`, `path`), because the capture ran without a browser and so had none.
