import { conflictKey } from "./statement-resolve-events";
import type { Claim, Fragment, Paper, Source } from "./statement-types";

export const excerptLimit = 4096;
export const claimLimit = 128;
export const fragmentLimit = 48;

// Textarea selections use UTF-16 offsets. Never round an excerpt out to a whole line.
export function excerpt(text: string, start: number, end: number) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start > end)
    return;
  const raw = start === end ? text : text.slice(start, end);
  const value = raw.trim();
  if (
    !value ||
    value.length > excerptLimit ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value) ||
    /[\ud800-\udfff]/u.test(value)
  )
    return;
  const at = (start === end ? 0 : start) + raw.indexOf(value);
  return { value, start: at, end: at + value.length };
}

export function fragment(id: string, source: Source, text: string): Fragment {
  return {
    id,
    source,
    text,
    scope: "unknown",
    period: "unknown",
    role: "unknown",
    missing: true,
    early: false,
  };
}
export const bareNumber = (text: string) =>
  /^[\s+\-.,%−\p{Number}]+(?:kg|g|千克|公斤|克|キロ|킬로)?$/iu.test(text.trim());

export function hint(text: string) {
  const example =
    /占位|样例|樣例|例子|举例|演示|示例|サンプル|記載例|見本|예시|예제|placeholder|sample|demo|example|["“](?:货号|貨號|sku|品番|품번)["”]/i.test(
      text,
    );
  const quote = /^\s*>/m.test(text);
  const layer: Claim["layer"] = example
    ? "example"
    : /^\s*>\s*>/m.test(text)
      ? "nested"
      : quote
        ? "quote"
        : "unknown";
  const negative =
    /别|別|先不|不要|不采用|不採用|并非|並非|ではな|でなく|ないで|しない|아니|말고|금지|\b(?:not|never|don['’]t)\b/i.test(
      text,
    );
  const ask = /[?？]|请核对|請核對|please check|확인해|ご確認/i.test(text);
  const change = /改为|改為|改成|更正|修正|変更|정정|변경|수정|\b(?:change|correct|set|update)\b/i.test(text);
  const proposal =
    /想|打算|建议|建議|拟|擬|検討|提案|제안|싶|\b(?:propos\w*|consider|want|plan|suggest)\b/i.test(text);
  const withdraw = /撤回|取り消|철회|withdraw|retract/i.test(text);
  const intent: Claim["intent"] = example
    ? "example"
    : quote
      ? "relay"
      : proposal
        ? "proposal"
        : ask
          ? "ask"
          : negative
            ? "deny"
            : withdraw
              ? "withdraw"
              : "unknown";
  const minus =
    /(?:减少|減少|再减|再減|下调|下調|減らす|차감|감소|subtract|decrease by|reduce by)\s*(\d+(?:\.\d+)?)/i.exec(
      text,
    );
  const plus = /(?:增加|再加|追加|증가|add|increase by)\s*(\d+(?:\.\d+)?)/i.exec(text);
  const same = /仍为|仍為|还是|還是|照旧|照舊|维持|維持|据え置|のまま|유지|그대로|unchanged|\bkeep\b/i.test(
    text,
  );
  const kind: Claim["kind"] =
    example || negative || ask || proposal || quote
      ? "unknown"
      : withdraw
        ? "withdraw"
        : change
          ? "set"
          : minus || plus
            ? "delta"
            : same
              ? "keep"
              : "unknown";
  const from = /(?:从|從|由|from)\s*(\d+(?:\.\d+)?)/i.exec(text)?.[1] ?? "";
  const qty =
    /(?:改为|改為|改成|更正为|更正為|仍为|仍為|维持|維持|to|keep)\s*(\d+(?:\.\d+)?)/i.exec(text)?.[1] ?? "";
  return {
    intent,
    layer,
    kind,
    from: kind === "set" ? from : "",
    qty:
      kind === "delta"
        ? minus
          ? "-" + minus[1]
          : (plus?.[1] ?? "")
        : kind === "set" || kind === "keep"
          ? qty
          : "",
    negative,
    example,
  };
}
export function selection(f: Fragment, id: string, start: number, end: number): Claim | undefined {
  const part = excerpt(f.text, start, end);
  if (!part || bareNumber(part.value)) return;
  const h = hint(part.value);
  const prior = f.text.slice(0, part.start).split("\n").at(-1) ?? "";
  const quoted = /^\s*>\s*>/.test(prior) ? "nested" : /^\s*>/.test(prior) ? "quote" : undefined;
  const layer = quoted ?? h.layer;
  const relay = layer === "quote" || layer === "nested";
  return {
    id,
    fragment: f.id,
    start: part.start,
    end: part.end,
    layer,
    intent: relay ? "relay" : h.intent,
    kind: relay ? "unknown" : h.kind,
    relation: relay ? "forward" : "original",
    verified: false,
    key: "",
    group: "",
    order: "",
    unit: "",
    from: relay ? "" : h.from,
    qty: relay ? "" : h.qty,
    notice: "",
    prev: "",
    at: "",
    evidence: "",
    ...(relay ? { scope: "unknown", period: "unknown" } : {}),
  };
}
export function initialText(p: Paper) {
  return p.fragments
    .filter((f) => f.early)
    .map((f) => f.text)
    .join("\n\n");
}

function keepReplies(p: Paper, affected: Set<string>) {
  return p.replies.filter(
    (r) => ![r.claim, r.target, r.via, r.requires].some((id) => id !== undefined && affected.has(id)),
  );
}
// Preferences compare a specific set of alternatives. Once an approved
// member is removed, amended or added, ask again only for that field.
function invalidateChoices(claims: Claim[], affected: Claim[]) {
  const fields = new Set(affected.filter((c) => c.verified).map(conflictKey));
  return claims.map((c) => (c.selected && fields.has(conflictKey(c)) ? { ...c, selected: undefined } : c));
}
export function removeClaim(p: Paper, id: string): Paper {
  return {
    ...p,
    claims: invalidateChoices(
      p.claims.filter((c) => c.id !== id),
      p.claims.filter((c) => c.id === id),
    ),
    replies: keepReplies(p, new Set([id])),
  };
}
export function updateFragment(p: Paper, id: string, change: Partial<Omit<Fragment, "id" | "text">>): Paper {
  const fragments = p.fragments.map((f) => (f.id === id ? { ...f, ...change } : f));
  const touched = new Set(p.claims.filter((c) => c.fragment === id).map((c) => c.id));
  const claims = p.claims.map((c) =>
    touched.has(c.id) ? { ...c, verified: false, selected: undefined } : c,
  );
  return {
    ...p,
    fragments,
    claims: invalidateChoices(
      claims,
      p.claims.filter((c) => touched.has(c.id)),
    ),
    replies: keepReplies(p, touched),
  };
}
export function updateClaim(p: Paper, id: string, patch: Partial<Claim>): Paper {
  const edited = Object.keys(patch).some((k) => k !== "verified" && k !== "selected");
  const quote = patch.layer === "quote" || patch.layer === "nested";
  const claims: Claim[] = p.claims.map((c) =>
    c.id !== id
      ? c
      : {
          ...c,
          ...patch,
          ...(quote ? { scope: "unknown" as const, period: "unknown" as const } : {}),
          ...(edited
            ? { verified: false, selected: undefined }
            : patch.verified === false
              ? { selected: undefined }
              : {}),
        },
  );
  const touched =
    edited || patch.verified !== undefined ? [...p.claims, ...claims].filter((c) => c.id === id) : [];
  return {
    ...p,
    claims: invalidateChoices(claims, touched),
    replies: edited || patch.verified === false ? keepReplies(p, new Set([id])) : p.replies,
  };
}

export function preference(p: Paper, id: string, reason: string): Paper {
  const c = p.claims.find((x) => x.id === id);
  const text = reason.trim();
  if (
    !c?.verified ||
    text.length > 256 ||
    !text ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text)
  )
    return p;
  return {
    ...p,
    claims: p.claims.map((x) =>
      x.id === id
        ? { ...x, selected: text }
        : x.selected && conflictKey(x) === conflictKey(c)
          ? { ...x, selected: undefined }
          : x,
    ),
  };
}
export function changePolicy(p: Paper, patch: Partial<Paper["policy"]>): Paper {
  return {
    ...p,
    policy: { ...p.policy, ...patch },
    replies: [],
    claims: p.claims.map((x) => ({ ...x, verified: false, selected: undefined })),
  };
}
