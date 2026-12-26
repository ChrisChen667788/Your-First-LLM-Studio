# Product Recovery Operations

Scope: local source batch v6.2.0-v6.3.4, 2026-09-21. These controls do not
change public VERSION, distribution HOLD or production BLOCKED.

## Provider Identity and Fallback

`GET /api/providers/capabilities` returns exact configured model contracts,
source/review dates and effective capabilities. A vendor-supported modality is
not an account-tested modality. Unknown model IDs remain unreviewed; retired
identities and incompatible protocols are rejected before inference. Catalog
discovery is credential/endpoint/transport isolated, bounded, and does not
silently change the configured model. If a complete catalog omits that model,
dispatch fails; failed/partial discovery cannot prove absence and does not add
fallbacks. Streaming and non-streaming enforce the same lifecycle boundary.
The built-in Claude target uses an explicitly configured OpenAI-compatible
gateway. That adapter remains allowed, but is not treated as Anthropic-native
protocol evidence; Anthropic's own endpoint requires its native protocol.

`POST /api/providers/capabilities` probes catalog metadata only and requires the
existing trusted-operator policy. It is not a paid inference acceptance test.

Explicit fallback configuration is server-side:

```dotenv
FIRST_LLM_PROVIDER_FALLBACK_MODELS={"deepseek-api":["deepseek-v4-flash"]}
```

The per-target map takes precedence over `DEEPSEEK_FALLBACK_MODELS` for that
target, including an empty array to disable fallback. No built-in fallback is
chosen when neither setting is supplied. Candidates must also be advertised and
compatible. Routing-quality collection uses this same explicit list and still
requires a separately authorized execution because it performs inference.
No default model or local credential is changed by this batch.

Exact lifecycle facts were checked on September 21 against
[DeepSeek updates](https://api-docs.deepseek.com/updates/),
[Kimi models](https://platform.kimi.com/docs/models),
[Anthropic lifecycle](https://platform.claude.com/docs/en/about-claude/model-deprecations),
and [MiniMax protocol documentation](https://platform.minimax.io/docs/api-reference/text-anthropic-api).
Contracts are dated source facts, not guarantees about a particular account.

## Agent Usage and Replay

Native input/output/cache-read/cache-creation fields are retained separately
from local interaction-cache hits. A local hit records zero new provider usage
and preserves original usage under `cachedResponseUsage`. Normalized totals
are reported-count arithmetic, not a reconciled invoice or money saved.
Tool-call/result groups are validated before dispatch and retained together
during bounded compaction. Thinking/signature blocks are not rewritten.
Interrupted direct streams cannot become completed replay turns. Legacy
sessions without completion markers preserve compatibility behavior.
Direct-stream abort tests do not prove cancellation of delegated tool loops.

## Dataset and Index Recovery

Open `/retrieval`. With no dataset-key configuration, only the local `default`
dataset is available over HTTP. To enable named datasets, configure a JSON array
in `FIRST_LLM_RETRIEVAL_DATASET_KEYS`:

```json
[{"key":"replace-with-a-long-random-key","datasetId":"team-a","permissions":["read","index"]}]
```

Keys must be unique and at least 16 characters. `read` allows corpus/query/replay
access; `index` allows mutation. Importing or probing local filesystem paths
requires **both** `index` and `operator`. This is host-level authority; do not
grant `operator` to normal dataset clients. Send the key in
`x-retrieval-dataset-key` and scope in `x-retrieval-dataset`. Conflicting scopes
are rejected. The UI never saves keys to localStorage/sessionStorage and clears
document/query state on connection changes. A reload requires reconnecting.

These grants isolate the retrieval HTTP surface, not the whole application.
Trusted in-process Agent callers retain access to the local default corpus.
Do not use this local feature as organization identity, tenant RLS, or an OS
security boundary, and do not expose the entire Studio as a multi-tenant service.

CSV documents use pinned `csv-parse@6.1.0`; cell strings, leading zeros, empty
cells, escaped quotes and multiline content survive actual ingestion. Existing
documents are not silently rewritten on reads. To upgrade their parser/index:

1. Select the dataset and connect with a scoped key.
2. Preview re-indexing and inspect document/chunk/parser/index metadata.
3. Apply that exact preview. A concurrent source/index change returns `409`;
   generate a fresh preview before trying again.
4. Roll back the preceding index only when offered and after confirmation.
   Any later source mutation invalidates the old rollback fence.

The corpus, chunks, vectors and rollback snapshot commit atomically per dataset.
Malformed or future-schema files fail closed without replacing primary/backup
bytes. Lock contention is retryable. Unknown lock owners require operator
inspection, not blind removal. PDF/Notion fidelity, managed vector services and
deployed organization isolation require separate acceptance.

## Training Artifacts

New job launches pin Python/installed packages, worker bytes, backend, model,
dataset, recipe and config. Start is for fresh draft/staged jobs; Rerun stages a new
job. An unpinnable launch now stops before spawning a worker. At its own start,
the local worker rechecks the pinned script, Python, backend, recipe, model,
dataset and config bytes before spawning MLX; a mismatch records a failed job.
This is same-host launch integrity, not independent-worker attestation. The
current MLX worker does **not** restore optimizer/cursor state, so exact
Resume remains unavailable even when pins match. SWIFT and other preview
backends do not gain execution rights.

Recovery preflight compares immutable pins and actual checkpoint bytes.
`POST /api/finetune` with `action: "resume-preflight"`, `id`, and the pinned
SHA-256 `manifestDigest` inspects this boundary without changing job state.
The result remains `executable: false`; `start-job` rejects resume requests.
Export binds the exact evaluated step and checks safetensors, adapter config,
archive inventory and read-back checksums. Paths and symlinks must stay inside
the permitted artifact tree. A legacy job without launch pins cannot be
retroactively certified: preserve it and rerun a fresh job, then evaluate/export
the matching checkpoint. This validation is local artifact verification, not a
successful resumed training run or independent-worker parity.
