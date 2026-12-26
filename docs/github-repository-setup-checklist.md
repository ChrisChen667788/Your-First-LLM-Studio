# GitHub Repository Setup Checklist

Use this checklist after a release or when repository settings drift. It separates repository configuration from claims that require real runtime evidence.

## Repository Identity

- [ ] About description supports English and Chinese, fits GitHub's field limit, and matches the current positioning in `README.md` and `README.zh-CN.md`.
- [ ] Homepage points to the current project or documentation URL.
- [ ] Topics describe local model selection and evaluation, including `local-llm`, `model-comparison`, `benchmark`, `mlx` and `apple-silicon`.
- [ ] Social preview uses `public/oss-cover.png` and remains legible at GitHub crop sizes.
- [ ] Pinned copy describes comparing models on your own tasks and retesting past failures. Cross-check examples against the [local walkthrough](./local-evaluation-2026-12-26.md) and [runtime guide](./benchmark-lane-comparison.md). Keep dated launch copy in the archive.

## Community Files

- [ ] `README.md`, `README.zh-CN.md` and `modelscope/README.md` describe the same release state.
- [ ] [Contribution instructions](../CONTRIBUTING.md) link the [Chinese quickstart](./chinese-contributor-quickstart.md). [Community tasks](./open-source-backlog.md) point to open issues and the device feedback form.
- [ ] `LICENSE`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and issue templates are present and current.
- [ ] Support and disclosure routes do not expose private email, endpoint, or credential values.

## Branch And CI Protection

- [ ] `main` requires the CI workflow before merge.
- [ ] CI runs install, typecheck, lint, build, and production route smoke.
- [ ] Route-smoke JSON and server logs are uploaded when CI fails.
- [ ] Force pushes and branch deletion are restricted for `main`.
- [ ] Dependabot or an equivalent dependency alert path is enabled.

## Release Evidence

- [ ] Compare the source version in `VERSION` and `package.json` with [release-state.json](../release-state.json). Verify the public release and desktop preview separately against [GitHub Releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases).
- [ ] Run `npm run validate:screenshots` for the release capture manifest. Open the README and gallery images, check labels and review each for private data.
- [ ] Run `npm run validate:product-promo` for the film and its assets. Confirm README and ModelScope links resolve to the intended captures.
- [ ] Dynamic demos have an MP4 plus SHA-256 metadata receipt.
- [ ] Model, benchmark, training, and artifact claims link to durable evidence.
- [ ] Cloud, notarization, organization, and clean-machine claims stay blocked until external receipts exist.

## Security And Secrets

- [ ] No `.env.local`, API keys, provider tokens, model credentials, or secure manifests are tracked.
- [ ] Push protection and secret scanning are enabled where available.
- [ ] External operator identity and production manifests live outside the repository.
- [ ] Generated logs are reviewed before attaching them to public issues.

## Final Verification

Run from the repository root with the web app running in a separate terminal.

```bash
npm run typecheck:changed
npm run smoke:routes
npm run validate:release-truth
npm run validate:screenshots
npm run validate:product-promo
```

Record the command results in the release evidence document. Repository settings that cannot be verified from source should remain unchecked until confirmed in GitHub.
