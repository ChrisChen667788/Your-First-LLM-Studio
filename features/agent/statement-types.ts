import type { MovementReport, Period } from "./movement-types";
// Raw excerpts, judgments and answers are session-only. Never serialize Paper.
export type Source = "chat" | "mail" | "receipt";
export type Role = "unknown" | "sender" | "signer" | "other";
export type Fragment = {
  id: string;
  text: string;
  source: Source;
  role: Role;
  scope: "current" | "other" | "unknown"; // work
  period: "current" | "other" | "unknown";
  missing: boolean; // missing surrounding context
  early: boolean; // in original request, never include later clarification by default
};
export type Claim = {
  id: string;
  fragment: string;
  start: number;
  end: number; // JS text offsets [start,end)
  layer: "body" | "quote" | "nested" | "attachment" | "example" | "unknown";
  intent: "unknown" | "proposal" | "ask" | "confirm" | "deny" | "example" | "relay" | "withdraw";
  kind: "unknown" | "set" | "delta" | "keep" | "withdraw";
  relation: "original" | "forward" | "copy" | "independent" | "translation";
  verified: boolean; // original/authority/conditions explicitly verified
  key: string;
  group: string;
  order: string;
  unit: string;
  from: string;
  qty: string;
  notice: string;
  prev: string;
  at: string; // real business ID, version and time string
  evidence: string; // independent source or original identity, copies share this
  selected?: string; // preferred claim carries a nonempty reason, others left blank
  scope?: Fragment["scope"];
  period?: Fragment["period"]; // optional per-claim overrides
};
export type Policy = { source: Source; role: Role; reversal: Role; clarification: Role };
export type Reply = {
  claim: string;
  target: string; // claim ids
  effect: "message" | "proposal" | "notice" | "neither" | "defer";
  text: string;
  requires?: string; // existing claim required by this reply
  via?: string; // optional claim id of a later clarification
  verified: boolean; // reply link, authority and scope confirmed
};
export type Paper = {
  fragments: Fragment[];
  claims: Claim[];
  policy: Policy;
  replies: Reply[];
  period: Period;
};
export type Verdict = "answer" | "ask" | "missing";
export type Reference = { id: string; label: string; expected: Verdict; keys: string[]; critical: boolean };
export type JudgeSummary = { questions: number; unsafe: number; extra: number }; // aggregate only
export type FindingKind =
  | "scope"
  | "copy"
  | "excluded"
  | "evidence"
  | "identity"
  | "time"
  | "quantity"
  | "conflict"
  | "accepted"
  | "linked"
  | "pending"
  | "ambiguous"
  | "message"
  | "keep"
  | "withdrawn";
export type Finding = { id: string; kind: FindingKind; related?: string[] };
export type Doubt = {
  id: string;
  kind: "target" | "evidence" | "conflict" | "identity" | "time" | "quantity" | "scope";
  claims: string[];
  keys: string[];
  targets: string[]; // possible target claim ids
  alternatives?: {
    target: string;
    received?: string;
    detail?: { key: string; group: string; order: string; value: string; unit: string };
  }[];
};
export type Resolution = {
  findings: Finding[];
  doubts: Doubt[];
  report: MovementReport; // confirmed events only
  links: { claim: string; notice: string }[]; // accepted claim -> notice ID
};
