"use client";
import { useCallback, useState, useMemo, useRef, useLayoutEffect } from "react";
import type { Claim, Fragment, Paper, Source, Finding } from "./statement-types";
import { editorWords } from "./statement-editor-copy";
import {
  bareNumber,
  changePolicy,
  claimLimit,
  excerpt,
  fragment,
  fragmentLimit,
  hint,
  initialText,
  preference,
  removeClaim,
  selection,
  updateClaim,
  updateFragment,
} from "./statement-editor";
import ui from "./StatementEditor.module.css";

type Props = {
  locale: string;
  value: Paper;
  onChange: (paper: Paper) => void;
  onDrop: (id: string) => void;
  focus?: { id: string; tick: number };
  findings?: Finding[];
};
type Words = ReturnType<typeof editorWords>;
type Common = { c: Words; p: Paper; emit: Props["onChange"] };
function PickOne<T extends string>({
  name,
  id,
  label,
  value,
  options,
  onPick,
}: {
  name: string;
  id: string;
  label: string;
  value: T;
  options: Partial<Record<T, string>>;
  onPick: (v: T) => void;
}) {
  return (
    <label>
      {label}
      <select {...{ ["data-se-" + name]: id }} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((v) => (
          <option value={v} key={v}>
            {options[v]}
          </option>
        ))}
      </select>
    </label>
  );
}
function Rules({ p, c, emit }: Common) {
  const a = p.policy;
  return (
    <details data-se-policy="">
      <summary>
        {c.policy} · {c.sources[a.source]} / {c.roles[a.role]}
      </summary>
      <div className={ui.body}>
        <small>{c.reset}</small>
        <div className={ui.fields}>
          <PickOne
            name="policy-source"
            id=""
            label={c.quantity}
            value={a.source}
            options={c.sources}
            onPick={(source) => emit(changePolicy(p, { source }))}
          />
          {(["role", "reversal", "clarification"] as const).map((name) => (
            <PickOne
              key={name}
              name={"policy-" + name}
              id=""
              label={name === "role" ? c.author : name === "reversal" ? c.revoker : c.clarify}
              value={a[name]}
              options={c.roles}
              onPick={(v) => emit(changePolicy(p, { [name]: v }))}
            />
          ))}
        </div>
      </div>
    </details>
  );
}

function ClaimForm({
  p,
  c,
  f,
  row: r,
  emit,
  conflict,
  open,
  returnTo,
}: Common & {
  f: Fragment;
  row: Claim;
  conflict: boolean;
  open?: (node: HTMLDetailsElement | null) => void;
  returnTo: () => void;
}) {
  const id = r.id;
  const text = f.text.slice(r.start, r.end);
  const info = hint(text);
  const [reason, because] = useState("");
  // A layer correction can be undone only on this exact draft. An intervening
  // edit or revocation must not bring back a dependent statement or decision.
  const [undo] = useState(() => new WeakMap<Paper, Paper>());
  const [last, setLast] = useState<Claim>();
  const active = r.layer === "quote" || r.layer === "nested";
  const overrides = active ? c.scopes : { "": c.inherit, ...c.scopes };
  const patch = (d: Partial<Claim>) => emit(updateClaim(p, id, d));
  const changeLayer = (layer: Claim["layer"]) => {
    const next = updateClaim(p, id, { layer });
    undo.set(next, p);
    setLast(next.claims.find((x) => x.id === id));
    emit(next);
  };
  const area = useRef<HTMLDetailsElement | null>(null);
  function restore() {
    const prior = undo.get(p);
    if (prior) emit(prior);
    setLast(undefined);
    area.current?.querySelector<HTMLSelectElement>("[data-se-layer]")?.focus();
  }
  return (
    <details
      data-se-claim={id}
      ref={(node) => {
        area.current = node;
        open?.(node);
      }}
    >
      <summary>
        <bdi>{text.length > 65 ? text.slice(0, 64) + "…" : text}</bdi> ·{" "}
        <small>
          {c.layers[r.layer]} / {c.intents[r.intent]}
        </small>
      </summary>
      <div className={ui.body}>
        <div className={ui.context} dir="auto">
          {f.text.slice(Math.max(r.start - 55, 0), r.start)}
          <mark>{text}</mark>
          {f.text.slice(r.end, r.end + 55)}
        </div>
        {info.negative && <small>{c.caution}</small>}
        {info.example && <small>{c.placeholder}</small>}
        <div className={ui.fields}>
          <PickOne
            name="layer"
            id={id}
            label={c.section}
            value={r.layer}
            options={c.layers}
            onPick={changeLayer}
          />
          <PickOne
            name="intent"
            id={id}
            label={c.intent}
            value={r.intent}
            options={c.intents}
            onPick={(intent) => patch({ intent })}
          />
          <PickOne
            name="kind"
            id={id}
            label={c.kind}
            value={r.kind}
            options={c.kinds}
            onPick={(kind) => patch({ kind })}
          />
          <PickOne
            name="relation"
            id={id}
            label={c.relation}
            value={r.relation}
            options={c.relations}
            onPick={(relation) => patch({ relation })}
          />
          {(["scope", "period"] as const).map((k) => (
            <PickOne
              key={k}
              name={"claim-" + k}
              id={id}
              label={k === "period" ? c.period : c.work}
              value={r[k] ?? (active ? "unknown" : "")}
              options={overrides}
              onPick={(v) => patch({ [k]: v || undefined })}
            />
          ))}
        </div>
        {last === r && undo.has(p) && (
          <button type="button" data-se-undo={id} className="cc-link" onClick={restore}>
            {c.undo}
          </button>
        )}
        <div className={ui.fields}>
          {(Object.keys(c.fields) as Array<keyof typeof c.fields>).map((k) => (
            <label key={k}>
              {c.fields[k]}
              <input
                type="text"
                {...{ ["data-se-" + k]: id }}
                dir="auto"
                autoComplete="off"
                spellCheck={false}
                maxLength={256}
                placeholder={k === "at" ? "2026-01-03T00:00Z" : undefined}
                value={r[k]}
                onChange={(e) => patch({ [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <label className={ui.check}>
          <input
            type="checkbox"
            data-se-verified={id}
            checked={r.verified}
            onChange={(e) => patch({ verified: e.target.checked })}
          />
          {c.verified}
        </label>
        {r.selected ? (
          <div className={ui.stack}>
            <span>
              {c.reason} · <bdi>{r.selected}</bdi>
            </span>
            <button
              type="button"
              className="cc-link"
              data-se-defer={id}
              onClick={() => {
                because("");
                patch({ selected: undefined });
              }}
            >
              {c.defer}
            </button>
          </div>
        ) : (
          conflict &&
          r.verified && (
            <div className={ui.stack}>
              <label>
                {c.reason}
                <input
                  type="text"
                  autoComplete="off"
                  maxLength={256}
                  data-se-reason={id}
                  value={reason}
                  onChange={(e) => because(e.target.value)}
                />
              </label>
              <button
                type="button"
                data-se-choose={id}
                className="cc-button"
                disabled={!reason.trim()}
                onClick={() => {
                  emit(preference(p, id, reason));
                  because("");
                }}
              >
                {c.choose}
              </button>
            </div>
          )
        )}
        <button
          type="button"
          className="cc-link"
          data-se-delete={id}
          onClick={() => {
            emit(removeClaim(p, id));
            returnTo();
          }}
        >
          {c.dropClaim}
        </button>
      </div>
    </details>
  );
}

function Passage({
  p,
  c,
  emit,
  f,
  drop,
  nodes,
  goto,
  findings,
}: Common & {
  f: Fragment;
  drop: () => void;
  nodes: Map<string, HTMLDetailsElement>;
  goto: (id: string) => void;
  findings?: Finding[];
}) {
  const id = f.id;
  const original = useRef<HTMLTextAreaElement>(null);
  const [error, alert] = useState("");
  const rows = p.claims.filter((r) => r.fragment === id);
  const patch = (d: Partial<Fragment>) => emit(updateFragment(p, id, d));
  function mark() {
    const area = original.current;
    if (!area) return;
    const { selectionStart: start, selectionEnd: end } = area;
    const part = excerpt(f.text, start, end);
    if (!part || bareNumber(part.value)) {
      alert(part ? c.narrow : c.bad);
      area.focus();
      return;
    }
    const found = rows.find((r) => r.start === part.start && r.end === part.end);
    alert("");
    if (found) {
      goto(found.id);
      return;
    }
    if (p.claims.length >= claimLimit) {
      alert(c.full);
      return;
    }
    const r = selection(f, crypto.randomUUID(), start, end);
    if (!r) return;
    emit({ ...p, claims: [...p.claims, r] });
    goto(r.id);
  }
  return (
    <article data-se-fragment={id} className={ui.card}>
      <div className={ui.bar}>
        <strong>
          {c.sources[f.source]} · <bdi>{id}</bdi>
        </strong>
        <button className="cc-link" type="button" data-se-drop={id} onClick={drop}>
          {c.remove}
        </button>
      </div>
      <label>
        {c.original}
        <textarea
          data-se-original={id}
          ref={original}
          readOnly
          value={f.text}
          rows={Math.min(6, f.text.split("\n").length + 1)}
          dir="auto"
          spellCheck={false}
        />
      </label>
      <div className={ui.bar}>
        <small>{c.range}</small>
        <button type="button" className="cc-button" data-se-mark={id} onClick={mark}>
          {c.mark}
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
      <div className={ui.fields}>
        <PickOne
          name="source"
          id={id}
          label={c.source}
          value={f.source}
          options={c.sources}
          onPick={(source) => patch({ source })}
        />
        <PickOne
          name="role"
          id={id}
          label={c.role}
          value={f.role}
          options={c.roles}
          onPick={(role) => patch({ role })}
        />
        {(["scope", "period"] as const).map((k) => (
          <PickOne
            key={k}
            name={k}
            id={id}
            label={k === "period" ? c.period : c.work}
            value={f[k]}
            options={c.scopes}
            onPick={(v) => patch({ [k]: v })}
          />
        ))}
      </div>
      <div className={ui.bar}>
        {(["missing", "early"] as const).map((k) => (
          <label key={k} className={ui.check}>
            <input
              type="checkbox"
              {...{ ["data-se-" + k]: id }}
              checked={f[k]}
              onChange={(e) => patch({ [k]: e.target.checked })}
            />
            {c[k]}
          </label>
        ))}
      </div>
      {!f.early && <small>{c.later}</small>}
      {rows.map((r) => (
        <ClaimForm
          key={r.id}
          p={p}
          emit={emit}
          c={c}
          f={f}
          row={r}
          open={(node) => {
            if (node) nodes.set(r.id, node);
            else nodes.delete(r.id);
          }}
          returnTo={() => original.current?.focus()}
          conflict={!!findings?.some((x) => x.id === r.id && x.kind === "conflict")}
        />
      ))}
    </article>
  );
}

export default function StatementEditor({
  locale,
  value: p,
  onChange: emit,
  onDrop,
  focus,
  findings,
}: Props) {
  const c = useMemo(() => editorWords(locale), [locale]);
  const [draft, write] = useState("");
  const [source, pick] = useState<Source>("chat");
  const [consent, allow] = useState("");
  const [error, alert] = useState("");
  const editor = useRef<HTMLElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const [nodes] = useState(() => new Map<string, HTMLDetailsElement>());
  const [jump, go] = useState<{ fragment?: string; id?: string }>();
  const composing = useRef(false);
  const initial = initialText(p);
  const show = useCallback(
    (id: string) => {
      const node = nodes.get(id);
      if (node) {
        node.open = true;
        node.querySelector<HTMLSelectElement>("[data-se-layer]")?.focus();
      }
    },
    [nodes],
  );
  const focusId = focus?.id;
  useLayoutEffect(() => {
    if (focusId) show(focusId);
  }, [focusId, focus?.tick, show]);
  useLayoutEffect(() => {
    if (jump?.id) show(jump.id);
    if (jump?.fragment) {
      const target = Array.from(
        editor.current?.querySelectorAll<HTMLTextAreaElement>("[data-se-original]") ?? [],
      ).find((n) => n.dataset.seOriginal === jump.fragment);
      target?.focus();
    }
  }, [jump, show]);
  function authorize(checked: boolean) {
    const el = input.current;
    if (!checked || !el) {
      allow("");
      return;
    }
    const part = excerpt(draft, el.selectionStart, el.selectionEnd);
    if (!part) {
      alert(c.bad);
      el.focus();
      return;
    }
    alert("");
    allow(part.value);
  }
  function add() {
    if (composing.current || !consent || !input.current) return;
    if (p.fragments.length >= fragmentLimit) {
      alert(c.full);
      return;
    }
    let n = 1;
    while (p.fragments.some((x) => x.id === "M" + n)) n++;
    const f = fragment("M" + n, source, consent);
    emit({ ...p, fragments: [...p.fragments, f] });
    allow("");
    alert("");
    write("");
    go({ fragment: f.id });
  }
  return (
    <section
      className={ui.root}
      data-se-editor=""
      ref={editor}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (composing.current || e.nativeEvent.isComposing || e.keyCode === 229))
          e.stopPropagation();
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
      }}
    >
      <Rules p={p} emit={emit} c={c} />
      <div className={ui.card}>
        <PickOne
          name="source"
          id=""
          label={c.source}
          value={source}
          options={c.sources}
          onPick={(v) => {
            pick(v);
            allow("");
          }}
        />
        <label>
          {c.paste}
          <textarea
            data-se-text=""
            ref={input}
            spellCheck={false}
            dir="auto"
            autoComplete="off"
            rows={3}
            onSelect={(e) => {
              if (
                consent &&
                excerpt(draft, e.currentTarget.selectionStart, e.currentTarget.selectionEnd)?.value !==
                  consent
              )
                allow("");
            }}
            value={draft}
            onChange={(e) => {
              write(e.target.value);
              allow("");
              alert("");
            }}
          />
        </label>
        <small>{c.limit}</small>
        <label className={ui.check}>
          <input
            type="checkbox"
            data-se-consent=""
            checked={!!consent}
            onChange={(e) => authorize(e.target.checked)}
          />
          {c.consent}
        </label>
        {consent && (
          <div className={ui.context} data-se-approved="" dir="auto">
            {consent}
          </div>
        )}
        <button
          type="button"
          className="cc-button"
          data-se-add=""
          disabled={!draft.trim() || !consent}
          onClick={add}
        >
          {c.add}
        </button>
        {error && <small role="alert">{error}</small>}
      </div>
      {p.fragments.length > 0 && (
        <details data-se-preview="">
          <summary>{c.preview}</summary>
          <div className={ui.body}>
            <small>{c.offline}</small>
            <div className={ui.fields}>
              {(["a", "b"] as const).map((side) => (
                <div key={side} className={ui.stack}>
                  <strong>{c[side]}</strong>
                  <pre data-se-initial={side}>{initial || "—"}</pre>
                </div>
              ))}
            </div>
            <strong>{c.local}</strong>
            {p.claims.map((x) => (
              <div key={x.id}>
                <bdi>{x.fragment}</bdi> · {c.layers[x.layer]} · {c.intents[x.intent]} · {c.kinds[x.kind]} ·{" "}
                <bdi>
                  {x.key} {x.qty} {x.unit}
                </bdi>
              </div>
            ))}
          </div>
        </details>
      )}
      {p.fragments.map((f) => (
        <Passage
          key={f.id}
          p={p}
          emit={emit}
          c={c}
          f={f}
          findings={findings}
          nodes={nodes}
          goto={(id) => go({ id })}
          drop={() => {
            onDrop(f.id);
            input.current?.focus();
          }}
        />
      ))}
    </section>
  );
}
