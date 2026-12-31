"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import {
  disks,
  freshObservation,
  machineLifetime,
  machineReload,
  modelChanges,
  observation,
  snapshotDelta,
  type Observation,
  type MachineSettings,
} from "./portable-machine";
import { machineText } from "./portable-machine-text";
import type { Scope } from "./portable-scope";
import css from "./PortableReview.module.css";

type Copy = ReturnType<typeof machineText>;
const action = "analysis-action";

function Reading({ item, previous, c }: { item: Observation; previous?: Observation; c: Copy }) {
  const { locale } = useLocale();
  const gib = (bytes: number | null) =>
    bytes === null
      ? c.unknown
      : bytes !== 0 && Math.abs(bytes) < 1024 ** 2
        ? bytes.toLocaleString(locale) + " B"
        : (bytes / 1024 ** 3).toLocaleString(locale, { maximumFractionDigits: 3 }) + " GiB";
  const volumeKeys = new Map<string, number>();
  return (
    <div className={css.card}>
      <time dateTime={new Date(item.at).toISOString()}>{new Date(item.at).toLocaleString(locale)}</time> · {item.system}
      <p>
        {c.pressure} · {item.pressure ? c[item.pressure.level] : c.unknown}
        {item.pressure && <> · {item.pressure.sensor === "available-ratio" ? c.estimated : "macOS VM"}</>}
      </p>
      <div className={css.scores}>
        {(["free", ...disks] as const).map((key) => {
          const entry = item[key],
            delta = previous ? snapshotDelta(previous, item, key) : null;
          const volume = typeof entry === "object" && entry ? entry : null;
          if (volume && !volumeKeys.has(volume.id)) volumeKeys.set(volume.id, volumeKeys.size + 1);
          return (
            <div className={css.tile} key={key} data-machine-sensor={key}>
              {c[key]}
              {volume && " · #" + volumeKeys.get(volume.id)}
              <strong>{gib(typeof entry === "number" ? entry : (volume?.bytes ?? null))}</strong>
              {delta !== null && (
                <span>
                  Δ {delta > 0 ? "+" : ""}
                  {gib(delta)}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <p>{c.volumes}</p>
      {previous && <p>{c.difference}</p>}
    </div>
  );
}

function Settings({ settings, c }: { settings: MachineSettings; c: Copy }) {
  const { model, limit, template } = settings;
  return (
    <div className={css.card}>
      <strong>{model.name}</strong> · {model.quantization} · Ollama {model.version}
      <p>
        {c.digest} · <code>{model.digest}</code>
      </p>
      <p>
        {c.context} · {model.context ?? c.unknown} · {c.bytes} · {model.bytes} B
      </p>
      <p>
        {c.instance} · {c[model.resident]}
        <br />
        {c.generation} · {c[model.capability]}
      </p>
      {limit && (
        <p>
          {c.limit} · {limit}
        </p>
      )}
      {template && (
        <p>
          {c.template} · <bdi>{template}</bdi>
        </p>
      )}
    </div>
  );
}

export function PortableMachine({ active }: { active?: Pick<Scope, "limit" | "total"> }) {
  const c = machineText(useInterfaceText());
  const [snapshots, setSnapshots] = useState<Observation[]>([]);
  const [phase, setPhase] = useState<"busy" | "error" | "disabled">();
  const [modelName, setName] = useState("");
  const [limit, setLimit] = useState("");
  const [template, setTemplate] = useState("");
  const [now, setNow] = useState(0);
  const [pinned, pin] = useState<{ settings: MachineSettings; snapshot: Observation }>();
  const [item, last] = snapshots;
  const previous = pinned?.snapshot ?? last;
  const selection = item?.models?.find((m) => m.name === modelName);
  const previousModel = previous?.models?.find((m) => m.name === modelName);
  const lastModel = last?.models?.find((m) => m.name === modelName);
  const refresh = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      refresh.current?.abort();
      refresh.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!item) return;
    const tick = () => setNow(Date.now());
    const timer = window.setTimeout(tick, Math.max(0, item.at + machineLifetime - Date.now()) + 5);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [item]);
  async function update() {
    if (refresh.current) return;
    const task = new AbortController();
    refresh.current = task;
    setPhase("busy");
    const timer = window.setTimeout(() => task.abort(), 9500);
    try {
      const result = await fetch("/api/benchmarks/machine", {
        method: "POST",
        signal: task.signal,
        cache: "no-store",
        mode: "same-origin",
        redirect: "error",
        headers: {
          "x-studio-lab": "device-check",
          "x-device-action": "resource-snapshot",
          ...(selection ? { "x-machine-digest": selection.digest } : {}),
        },
      });
      if (!result.ok) {
        if (refresh.current === task) setPhase(result.status === 403 ? "disabled" : "error");
        return;
      }
      const value = observation.parse(await result.json());
      if (refresh.current === task) {
        setSnapshots((previous) => [value, ...previous.slice(0, 1)]);
        setPhase(undefined);
        setNow(Date.now());
      }
    } catch {
      if (refresh.current === task) setPhase("error");
    } finally {
      window.clearTimeout(timer);
      if (refresh.current === task) refresh.current = null;
    }
  }
  const fresh = item && !phase && freshObservation(item, now);
  const settings = selection ? { model: selection, limit, template } : undefined;
  const reference = pinned?.settings ?? (previousModel ? { model: previousModel, limit, template } : undefined);
  const changes = reference && settings ? modelChanges(reference, settings) : [];
  const valid = !limit || /^[1-9]\d{0,8}$/.test(limit);
  return (
    <details className={css.panel} data-machine="">
      <summary>{c.title}</summary>
      <p>{c.note}</p>
      <button
        type="button"
        className={action}
        data-machine-refresh=""
        aria-disabled={phase === "busy"}
        onClick={() => void update()}
      >
        {c.refresh}
      </button>
      <p data-machine-status="" role="status">
        {phase && c[phase]} {item && (fresh ? c.current : c.stale)}
      </p>
      {phase === "disabled" && (
        <p>
          <code>FIRST_LLM_WEB_HOST=127.0.0.1 FIRST_LLM_DEVICE_CHECK=1</code>
        </p>
      )}
      <p className={css.note}>{c.sensor}</p>
      {item && (
        <>
          <Reading item={item} previous={previous === item ? undefined : previous} c={c} />
          {previous && previous !== item && (
            <details>
              <summary>{pinned ? c.baseline : c.past}</summary>
              <Reading item={previous} c={c} />
            </details>
          )}
          {item.models?.length ? (
            <label>
              {c.choose}
              <select
                data-machine-model=""
                value={selection?.name ?? ""}
                onChange={(event) => setName(event.currentTarget.value)}
                disabled={phase === "busy"}
              >
                <option value="">—</option>
                {item.models.map((m) => (
                  <option value={m.name} key={m.name}>
                    {m.name} · {m.quantization}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {(!item.models?.length || (modelName && !selection)) && <p>{c.unavailable}</p>}
          {settings && (
            <>
              <Settings settings={settings} c={c} />
              {last && last.source === item.source && last.at < item.at && machineReload(lastModel, selection) && (
                <p data-machine-reload="" className={css.note}>
                  {c.reload}
                </p>
              )}
              <p>{c.plan}</p>
              <div className="grid gap-2">
                <label>
                  {c.limit}
                  <input
                    className="block w-full min-w-0 max-w-full rounded border bg-transparent p-2"
                    data-machine-limit=""
                    inputMode="numeric"
                    value={limit}
                    onChange={(event) => setLimit(event.currentTarget.value)}
                    maxLength={10}
                    aria-invalid={!valid}
                    autoComplete="off"
                  />
                </label>
                {!valid && <span role="alert">{c.invalid}</span>}
                {valid && settings.model.context !== null && Number(limit) > settings.model.context && (
                  <span role="status">{c.over}</span>
                )}
                <label>
                  {c.template}
                  <input
                    className="block w-full min-w-0 max-w-full rounded border bg-transparent p-2"
                    data-machine-template=""
                    autoComplete="off"
                    spellCheck={false}
                    value={template}
                    maxLength={128}
                    onChange={(event) => setTemplate(event.currentTarget.value)}
                  />
                </label>
              </div>
            </>
          )}
          {active && (
            <p data-machine-budget="">
              {c.budget} · {active.total} / {active.limit}
            </p>
          )}
          {pinned && (
            <>
              <strong>{c.baseline}</strong>
              <Settings settings={pinned.settings} c={c} />
            </>
          )}
          <p role="status" data-machine-change="">
            {!!changes.length && (
              <>
                {c.changed} · {changes.map((k) => c[k]).join(" · ")}
              </>
            )}
          </p>
          <button
            type="button"
            className={action}
            data-machine-freeze=""
            aria-pressed={!!pinned}
            disabled={
              !pinned &&
              (!fresh ||
                !settings ||
                !valid ||
                settings.model.resident === "disputed" ||
                ["disputed", "unsupported"].includes(settings.model.capability))
            }
            onClick={() => {
              if (pinned) pin(undefined);
              else if (settings && freshObservation(item, Date.now())) pin({ settings, snapshot: item });
              else setNow(Date.now());
            }}
          >
            {pinned ? c.remove : c.freeze}
          </button>
        </>
      )}
    </details>
  );
}
