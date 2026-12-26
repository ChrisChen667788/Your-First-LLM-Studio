const boundaries = [
  ["Bounded review queries", "Strict filters, stable ordering, bounded pages and invalid-query rejection."],
  ["Manifest selection", "Search and details remain scoped to one exact manifest digest."],
  ["Evidence lineage", "Current, expired, revoked and superseded records expose safe metadata."],
  ["Coverage matrix", "Six global stages and fourteen independent evidence pairs remain inspectable."],
  ["Conflict inspection", "Distinct conflicting digests are visible only within their manifest."],
  ["Quarantine queue", "Lease-aware open, claimed and resolved case filters reflect current ownership."],
  ["Operator case actions", "Authenticated claim and release preserve revision and ownership fencing."],
  ["Rotation preflight", "Preview and admission agree on current trust and manifest-level replay."],
  ["Decision preflight", "Preview evaluates signature, current evidence, quorum and consumed requests."],
  ["Review snapshot fencing", "Changed intake, trust, policy or operation state invalidates reviewed admission."],
  ["Verified restore", "Rehashed backups cannot forge signed decisions, rotations or case resolutions."],
  ["Restore preview", "Read-only merge diffs preserve newer records and do not import active ownership."],
  ["Audit lifecycle", "GET export is read-only; explicit export receipts have bounded retention."],
  ["CLI workflows", "CLI queries and snapshot-bound actions execute through the shared HTTP service."],
  ["Bilingual workbench", "Configured and empty desktop/mobile workflows support inspection, actions and recovery."],
] as const;

export const ACTIVATION_REVIEW_PLANS = boundaries.map(([label, acceptance], index) => ({
  version: index < 10 ? `v6.0.${index}` : `v6.1.${index - 10}`, label, acceptance,
}));
