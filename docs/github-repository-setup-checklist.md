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

## Publishing the project pages

- [ ] Start with the [source](../README.md), [Chinese page](../README.zh-CN.md) and [ModelScope card](../modelscope/README.md). Check the first sentence, working sample, model support limits and version choice on all three. The ModelScope introduction goes before navigation so the platform can index useful text.
- [ ] Keep the GitHub homepage pointed at the [documentation index](./README.md). Use the [media kit](./media-kit.md) and [community testing plan](./community-testing.md) for demonstrations.
- [ ] Check the release page for actual assets and confirm the candidate and public channels separately. Inspect generated categories in [release.yml](../.github/release.yml). Avoid promoting a local build through a new label.
- [ ] Run the page checks below and use an empty output directory to preview ModelScope. Review the manifest, especially raw downloads and the setup commands. The renderer generates files locally and does not upload anything.

```sh
node --import tsx --test tests/community-pages.test.ts tests/modelscope-docs.test.ts tests/model-support-docs.test.ts tests/model-switch-example.test.ts
node scripts/render-modelscope-docs.mjs --out output/modelscope-pages \
  --include docs/README.md --include CHANGELOG.md --include docs/releases/README.md \
  --include docs/model-switch-walkthrough.md --include examples/model-switch/README.md \
  --include docs/media-kit.md --include docs/community-testing.md \
  --include docs/benchmark-lane-comparison.md --include docs/device-feedback.md
```

- [ ] Compare each remote tip to the last verified revision before syncing. Preserve the existing history of each branch. ModelScope `main` mirrors the GitHub source tree. On `master` apply only the reviewed ModelScope overlay to the same source. Check the actual raw JSON sample, rendered card, screenshots and film after upload.
- [ ] For pull mirrors, compare branch and tag references with the source after the sync has run. Record a delay separately. Do not treat a successful upstream push as confirmation that another service has pulled it.
