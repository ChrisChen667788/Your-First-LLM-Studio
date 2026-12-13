# Contributing

[跨设备复测与改进建议 / Device checks](./docs/device-feedback.md) · [共同贡献者 / Project credits](./CONTRIBUTORS.md)


Thanks for taking a look at Local Agent Lab.

Chinese quickstart: [`docs/chinese-contributor-quickstart.md`](./docs/chinese-contributor-quickstart.md)

## Development setup

```bash
nvm install 22
nvm use 22
npm install
cp .env.example .env.local
```

Start the UI:

```bash
npm run dev
```

Optional local model gateway:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -U pip
pip install mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

## Pull request guidelines

- Keep changes focused.
- Include a short verification summary.
- If you change runtime or benchmark behavior, include one real benchmark note.
- Do not commit secrets, local `.env` files, or private endpoints.
- Install the pre-push hook once: `npm run hooks:install`. It runs the secret scan below before every push.

## Secret scan

`npm run secret-scan` checks every tracked file for anything that looks like a credential
(vendor key formats such as `sk-…`, JWTs, GitHub / AWS / Google tokens, private-key blocks, `XXX_API_KEY=value`
in docs and configs, hard-coded fallbacks like `process.env.X_KEY || "…"`). If a local `.env` / `.env.local` exists,
its real values are matched verbatim as well. Output only shows a redacted prefix.

- The pre-push hook (`npm run hooks:install`) also scans the message and added lines of every commit you are
  about to push — including a key that was committed and then deleted. A force-push does not remove a commit
  that was already pushed; it can still be fetched by hash.
- CI runs it on every push (no `.env` there, so only the format rules apply).
- Fake keys in tests: make them obviously fake (a word like `test` / `fake` plus hyphens, or a run like
  `abcdef`), or add the fingerprint printed by the scan to `scripts/secret-scan-allow.json` with a reason.
- `scripts/release-security-preflight.mjs` remains the release-time check; this one runs on every push.

## Code style

- TypeScript + Next.js app code should pass:

```bash
./node_modules/.bin/tsc --noEmit
```

- Smoke checks:

```bash
./scripts/smoke-test.sh
```

## Reporting issues

If you hit a bug, include:

- what you expected
- what happened instead
- whether the issue was local, remote, or benchmark-specific
- relevant logs or screenshots if available

For benchmark regressions, use the per-run **Issue summary** export in `/benchmarks` so the issue includes the run profile, target metrics, and classified failures.
