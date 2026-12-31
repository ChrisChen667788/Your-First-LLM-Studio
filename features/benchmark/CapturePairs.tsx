"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { canRead, readPiece, pairPieces, previewPairs, type Assignment, type Piece } from "./capture-pairs";
import type { IntakeProps } from "./portable-intake";
import type { TimedAttempt } from "./portable-wait-binding";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";
const action = "analysis-action";
function PairContent({ slot, prompt, answer }: { slot: string; prompt?: string; answer: string }) {
  const [open, toggle] = useState(false);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{slot}</summary>
      {open && (
        <>
          <pre dir="auto">{prompt}</pre>
          <pre dir="auto">{answer}</pre>
        </>
      )}
    </details>
  );
}
export function CapturePairs({
  intake,
  runs,
  update,
}: {
  intake: IntakeProps;
  runs: TimedAttempt[];
  update: (v: TimedAttempt[]) => void;
}) {
  const t = useInterfaceText(),
    [items, set] = useState<Piece[]>([]),
    [busy, wait] = useState(false),
    [error, fail] = useState(false),
    [selection, assign] = useState<Record<string, Assignment>>({}),
    [undo, save] = useState<{ before: TimedAttempt[]; after: TimedAttempt[] }>();
  const version = useRef(0),
    serial = useRef(0),
    picker = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(notice);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const groups = useMemo(() => pairPieces(items), [items]);
  const stage = previewPairs(
    intake,
    groups.flatMap((g) => (g.pair ? [g.pair] : [])),
    selection,
    runs,
  );
  function change(next: Piece[]) {
    set(next);
    const ids = new Set(pairPieces(next).map((g) => g.pair?.id));
    assign((old) => Object.fromEntries(Object.entries(old).filter(([id]) => ids.has(id))));
  }
  function cancel() {
    version.current++;
    wait(false);
    fail(false);
    focus();
  }
  async function add(files: File[], replace?: number) {
    if (!files.length) return;
    const ticket = ++version.current;
    fail(false);
    const keep = items.filter((p) => p.key !== replace);
    if (!canRead([...keep, ...files])) {
      fail(true);
      wait(false);
      focus();
      return;
    }
    wait(true);
    const incoming: Piece[] = [];
    for (const file of files) {
      incoming.push(await readPiece(file, ++serial.current));
      if (ticket !== version.current) return;
    }
    change(
      replace === undefined ? [...items, ...incoming] : items.map((i) => (i.key === replace ? incoming[0] : i)),
    );
    wait(false);
    focus();
  }
  const labels = {
    size: t("超过上限", "Too large", "超過上限", "크기 초과", "上限超過"),
    syntax: t("无法读取", "Unreadable", "無法讀取", "읽을 수 없음", "読み取り不可"),
    paired: t("唯一配对", "Unique pair", "唯一配對", "단일 연결", "一意に対応"),
    linked: t("计时附件", "Timing file", "計時附件", "시간 파일", "計測ファイル"),
    missing: t("缺配套文件", "Missing counterpart", "缺配套檔案", "짝 없음", "対応ファイルなし"),
    ambiguous: t(
      "多份匹配，移除多余副本",
      "Multiple matches. Remove extra copies.",
      "多份相符，移除多餘副本",
      "중복 파일을 제거하세요",
      "重複を除いてください",
    ),
    conflict: t("冲突", "Conflict", "衝突", "충돌", "不一致"),
    choose: t(
      "选择侧别和题号",
      "Choose a side and task",
      "選擇側別與題號",
      "대상과 문항 선택",
      "対象と設問を選択",
    ),
    confirm: t(
      "已核对请求、侧别和题号",
      "I checked the request, side and task",
      "已核對請求、側別與題號",
      "요청, 대상, 문항 확인 완료",
      "リクエストと対象、設問を確認済み",
    ),
    ready: t("待新增", "To add", "待新增", "추가 예정", "追加予定"),
    limit: t("已达 128 次上限", "128 attempts reached", "已達 128 次上限", "128회 한도 도달", "128 件の上限"),
    duplicate: t("重复", "Duplicate", "重複", "중복", "重複"),
  };
  const title = t(
    "批量配对响应与计时",
    "Pair logs and timings",
    "批次配對回應與計時",
    "응답과 시간 일괄 연결",
    "応答と計測を一括照合",
  );
  const limits = t(
    "最多 16 份，共 4 MiB。单份响应 1 MiB，计时附件 256 KiB。",
    "Up to 16 files and 4 MiB total. 1 MiB per log, 256 KiB per timing.",
    "最多 16 份，共 4 MiB。單份回應 1 MiB，計時附件 256 KiB。",
    "최대 16개, 총 4 MiB. 로그당 1 MiB, 시간 파일당 256 KiB.",
    "最大 16 件、合計 4 MiB。ログ 1 MiB、計測 256 KiB まで。",
  );
  return (
    <details
      className={css.panel}
      data-pairs=""
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void add(Array.from(e.dataTransfer.files));
      }}
    >
      <summary>{title}</summary>
      <p>{limits}</p>
      <div className={css.actions}>
        <button type="button" className={action} data-pairs-open="" onClick={() => picker.current?.click()}>
          {t(
            "选择或拖入文件",
            "Choose or drop files",
            "選取或拖入檔案",
            "파일 선택 또는 놓기",
            "ファイルを選択またはドロップ",
          )}
        </button>
        <input
          type="file"
          multiple
          hidden
          ref={picker}
          data-pairs-files=""
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void add(files);
          }}
        />
        {busy ? (
          <button type="button" data-pairs-stop="" className={action} onClick={cancel}>
            {t("取消读取", "Cancel reading", "取消讀取", "읽기 취소", "読み込みを中止")}
          </button>
        ) : (
          !!(items.length || error) && (
            <button
              type="button"
              data-pairs-clear=""
              className={action}
              onClick={() => {
                cancel();
                change([]);
              }}
            >
              {t("清空预览", "Clear preview", "清空預覽", "미리보기 지우기", "プレビューを消去")}
            </button>
          )
        )}
      </div>
      <div role="status" tabIndex={-1} ref={notice} data-pairs-status="" aria-busy={busy}>
        {error && (
          <p role="alert">
            {labels.size} · {limits}
          </p>
        )}
        <p>
          {labels.ready} {stage.additions.length} · {labels.duplicate} {stage.duplicates} · {labels.conflict}{" "}
          {stage.conflicts + groups.filter((g) => g.status === "conflict" && g.item.data.kind === "clock").length}{" "}
          ·{" "}
          {t(
            "0 次推理，仅计时",
            "0 calls, timings only",
            "0 次推論，僅計時",
            "추론 0회, 시간만 기록",
            "推論 0 回、計測のみ",
          )}
        </p>
        {undo?.after === runs && (
          <strong>
            {t(
              "已加入等待分析",
              "Added to wait analysis",
              "已加入等待分析",
              "대기 분석에 추가됨",
              "待ち時間の分析に追加しました",
            )}{" "}
            · {runs.length - undo.before.length}
          </strong>
        )}
      </div>
      {groups.map(({ item, pair, status, line, other }) => {
        const { key, name } = item;
        const decision = stage.decisions.find((d) => d.id === pair?.id)?.state;
        const selected = pair && selection[pair.id];
        const changeSlot = (value: Assignment) => pair && assign((old) => ({ ...old, [pair.id]: value }));
        return (
          <div key={key} className={css.card} data-pairs-item={status}>
            <strong>
              #{key} · <bdi>{name}</bdi>
            </strong>
            <p>
              {labels[status]} {other && "↔ #" + other} {line && "· L" + line}
            </p>
            {pair && (
              <>
                <p>
                  {pair.preview.protocol} · <bdi>{pair.preview.result.model}</bdi> ·{" "}
                  <bdi>{pair.timing.request}</bdi>
                </p>
                <label>
                  {labels.choose}
                  <select
                    data-pairs-slot=""
                    disabled={busy}
                    value={selected?.slot ?? ""}
                    onChange={(e) => changeSlot({ slot: e.target.value })}
                  >
                    <option value="">—</option>
                    {(["A", "B"] as const).flatMap((side) =>
                      intake.active[side].map((n) => (
                        <option key={side + n} value={side + n}>
                          {side} · #{n}
                        </option>
                      )),
                    )}
                  </select>
                </label>
                {selected?.slot && (
                  <PairContent
                    key={pair.id + selected.slot}
                    slot={selected.slot}
                    prompt={intake.plan.tasks.find((t) => t.line === Number(selected.slot.slice(1)))?.prompt}
                    answer={pair.preview.result.text}
                  />
                )}
                {(decision === "confirm" || decision === "ready") && (
                  <label className={css.confirm}>
                    <input
                      type="checkbox"
                      data-pairs-confirm=""
                      disabled={busy}
                      checked={selected?.checked === intake.rows}
                      onChange={(e) =>
                        changeSlot({
                          slot: selected?.slot ?? "",
                          checked: e.target.checked ? intake.rows : undefined,
                        })
                      }
                    />
                    {labels.confirm}
                  </label>
                )}
                {decision && decision !== "choose" && decision !== "confirm" && (
                  <strong data-pairs-decision={decision}>{labels[decision]}</strong>
                )}
              </>
            )}
            <div className={css.actions}>
              <button
                className={action}
                type="button"
                onClick={(e) => (e.currentTarget.nextElementSibling as HTMLInputElement).click()}
              >
                {t("更换", "Replace", "更換", "교체", "差し替え")} #{key}
              </button>
              <input
                hidden
                data-pairs-replace=""
                type="file"

                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void add([file], key);
                }}
              />
              <button
                type="button"
                className={action}
                data-pairs-remove=""
                onClick={() => {
                  cancel();
                  change(items.filter((p) => p !== item));
                }}
              >
                {t("移除", "Remove", "移除", "제거", "削除")} #{key}
              </button>
            </div>
          </div>
        );
      })}
      <div className={css.actions}>
        <button
          className={action}
          type="button"
          disabled={busy || !stage.additions.length}
          data-pairs-apply=""
          onClick={() => {
            if (!stage.additions.length || busy) return;
            const next = [...runs, ...stage.additions];
            assign((old) =>
              Object.fromEntries(
                Object.entries(old).map(([id, item]) => [
                  id,
                  stage.decisions.some((d) => d.id === id && d.state === "ready") ? { slot: item.slot } : item,
                ]),
              ),
            );
            update(next);
            save({ before: runs, after: next });
            focus();
          }}
        >
          {t("计入等待分析", "Add to wait analysis", "計入等待分析", "대기 분석에 추가", "待ち時間の分析に追加")} ·{" "}
          {stage.additions.length}
        </button>
        {undo?.after === runs && (
          <button
            type="button"
            className={action}
            data-pairs-undo=""
            disabled={busy}
            onClick={() => {
              update(undo.before);
              save(undefined);
              focus();
            }}
          >
            {t("撤销本批计时", "Undo batch", "復原本批計時", "일괄 추가 취소", "一括追加を取り消す")}
          </button>
        )}
      </div>
    </details>
  );
}
