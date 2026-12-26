# Contributing to First LLM Studio

[中文快速上手](./docs/chinese-contributor-quickstart.md) · [Open issues](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues) · [Project credits](./CONTRIBUTORS.md)

To help without changing code, [try a device check](./docs/device-feedback.md) or [share a setup problem](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19). If you used Studio again to choose a model, tell us which saved tasks you kept and what changed your decision. Leave out the prompts and answers.

## Pick a starting point

| To help with | Start here | What to include |
|---|---|---|
| A bad or missing answer | [Example pack](./examples/model-switch/README.md) · [Bug report](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=bug_report.yml) | The smallest invented input that reproduces the problem and the expected result |
| A language or device | [Community tests](./docs/community-testing.md) | OS family, runtime, model revision, what you could verify and where you stopped |
| A page or release | [Docs](./docs/README.md) · [Version policy](./docs/release-process.md) | The affected audience, whether to rerun and a working example |
| A usage question | [Q&A](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a) | What you wanted to do and which step needs clarification |

## First run

Use Node.js 22.13 or newer in the 22.x series. From the repository root, run these commands.

```bash
npm ci
npm run doctor:local
npm run dev:local
```

Open the [offline example](http://127.0.0.1:3011/benchmarks/upgrade?example=1) to inspect saved answers without installing weights or configuring a provider. For a live run, [choose a runtime](./docs/benchmark-lane-comparison.md) and select **Connect a local inference service** on the [upgrade page](http://127.0.0.1:3011/benchmarks/upgrade). Keep any existing `.env.local`. Copy only the settings you need from `.env.example`.

### Optional MLX gateway on Apple Silicon

Use a separate terminal and Python 3.12.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -U pip
pip install mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

## Interface changes

Review the complete user task with the [interface checklist](./docs/interface-acceptance.md) before merging a visible change. Keep before and after captures on the same data, locale, theme and viewport. Use synthetic examples in shared screenshots. Note any checks that need another device or a human reviewer.

With Studio running on port 3011, install Chromium once with `npx playwright install chromium`. Run `npm run test:analysis-ui`. Set `BENCHMARK_BROWSER_BASE_URL` for another local port. Add a keyboard path and a failure or empty state for any new panel. Reuse `checkAnalysisPanel` on fixture data only.

## Pull request guidelines

- Keep changes focused.
- Include a short verification summary.
- If you change runtime or benchmark behavior, include one real benchmark note.
- Do not commit secrets, local `.env` files, or private endpoints.
- Install the pre-push hook once: `npm run hooks:install`. It runs the secret scan below before every push.

## Secret scan

`npm run secret-scan` checks tracked text files up to 5 MiB for anything that looks like a credential
(vendor key formats such as `sk-…`, JWTs, GitHub / AWS / Google tokens, private-key blocks, `XXX_API_KEY=value`
in docs and configs, hard-coded fallbacks like `process.env.X_KEY || "…"`). If a local `.env` / `.env.local` exists,
its real values are matched verbatim as well. Output only shows a redacted prefix.

- The pre-push hook (`npm run hooks:install`) also scans the message and added lines of every commit you are
  about to push — including a key that was committed and then deleted. A force-push does not remove a commit
  that was already pushed; it can still be fetched by hash.
- CI checks the tracked snapshot and the incoming commit range on pull requests and updates to main. A manual run checks the snapshot. Local environment values stay on the developer machine.
- Fake keys in tests: make them obviously fake (a word like `test` / `fake` plus hyphens, or a run like
  `abcdef`), or add the fingerprint printed by the scan to `scripts/secret-scan-allow.json` with a reason.
- `scripts/release-security-preflight.mjs` remains the release-time check; this one runs on every push.

The installer leaves custom hooks and configured hook paths alone. With an existing hook,
integrate the scan before your push steps, forwarding the original ref list on stdin.
The project hook already calls Git LFS after a passing scan. Preserve that handoff exactly once.
If the scanner or Node is unavailable, the hook stops the push.

## Verification

For TypeScript changes, run the relevant tests and the type check. For example, the following test covers saved answers without calling a model.

```bash
node --import tsx --test tests/upgrade-history-answers.test.ts
./node_modules/.bin/tsc --noEmit
```

CI runs `tsc --noEmit` at the repository root. Run that command for browser tests and their fixtures too. The source-only typecheck and the browser test runner check different things.

For documentation, try the [page and example checks](./docs/github-repository-setup-checklist.md#publishing-the-project-pages). If you change a rule, describe whether existing reports need a new inference run or only a review of saved answers.

With the web app running, check routes in a second terminal.

```bash
npm run smoke:routes
```

## Reporting issues

If you hit a bug, include:

- what you expected
- what happened instead
- whether the issue was local, remote, or benchmark-specific
- a minimal synthetic example or a cropped, sanitized screenshot if helpful

For benchmark regressions, review the per-run **Issue summary** in `/benchmarks`. Remove private data, tokens, paths and endpoint details before sharing. Keep private replay archives local. See [SECURITY.md](./SECURITY.md) for vulnerability reports.
