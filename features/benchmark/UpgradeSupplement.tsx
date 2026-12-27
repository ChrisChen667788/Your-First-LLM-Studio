"use client";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { regressionRequest } from "./UpgradeRegressionControl";

export function UpgradeSupplement({ locale, id, parent, isEnglish = false }: {
  locale?: AppLocale;
  id: string; parent?: string; isEnglish?: boolean;
}) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const router = useRouter();
  const [preview, setPreview] = useState<{
    available: number;
    localOnly?: boolean;
    calls: number;
    strata: string[];
    children?: Array<{ id: string; label: string }>;
  }>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [open, setOpen] = useState(false),
    [revision, reload] = useState(0);
  const key = useRef("");
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetch("/api/benchmarks/regressions?supplementOf=" + encodeURIComponent(id), { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        return data;
      })
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setPreview(data);
          setError("");
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError("load");
      });
    return () => ctrl.abort();
  }, [id, open, revision]);
  return (
    <div className="space-y-2">
      {parent && (
        <Link className="text-cyan-200 underline" href={"/benchmarks/upgrade?id=" + encodeURIComponent(parent)}>
          {t("查看补测前的原答与判定", "View the original answers and decision", "檢視補測前的原答與判定", "추가 평가 전 답변과 판정 보기", "追加評価前の回答と判定を表示")}
        </Link>
      )}
      <details id="upgrade-supplement" onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (!e.currentTarget.open) { setPreview(undefined); setError(""); }
      }}>
        <summary className="cursor-pointer text-cyan-200">{t("只追加缺失分层的新材料", "Add independent tasks to fill gaps", "只追加缺失分層的新材料", "부족한 그룹에 새 자료만 추가", "不足した層に新しい資料のみ追加")}</summary>
        {preview?.children?.map((r) => (
          <Link className="block text-cyan-200 underline" key={r.id} href={"/benchmarks/upgrade?id=" + encodeURIComponent(r.id)}>
            <bdi>{r.label}</bdi> · {r.id.slice(0, 8)}
          </Link>
        ))}
        {preview?.available ? (
          <>
            <p className="break-words">
              <bdi>{preview.strata.join(t("、", ", ", "、", ", ", "、"))}</bdi> · {preview.available} {t("题", "tasks", "題", "문제", "問")} · {preview.calls}{" "}
              {t("次新推理。保存补测方案后再开始。原答卷保持不变。", "new calls. Save the plan, then start it separately. The original answers stay unchanged.", "次新推理。儲存補測方案後再開始。原答卷保持不變。", "회 새 추론. 추가 평가 계획을 저장한 뒤 시작하세요. 원본 답변은 유지됩니다.", "回の新規推論。追加評価の計画を保存してから開始します。元の回答は保持します。")}
            </p>
            {preview.localOnly && <p>{t("此补测整批仅本机。","All follow-up tasks stay local.","此補測整批僅本機。","추가 평가는 이 기기에서만 실행됩니다.","追加評価は端末内のみで実行します。")}</p>}
            <button
              className="rounded border px-3 py-1"
              type="button"
              disabled={busy || !!error}
              onClick={async () => {
                key.current ||= crypto.randomUUID();
                setBusy(true);
                try {
                  const data = await regressionRequest({ action: "supplement", id: key.current, parent: id, localConsent:preview.localOnly });
                  router.push("/benchmarks/upgrade?id=" + encodeURIComponent(data.id));
                } catch {
                  setError("save");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("保存补测方案", "Save supplemental plan", "儲存補測方案", "추가 평가 계획 저장", "追加評価計画を保存")}
            </button>
          </>
        ) : !error && (
          <p>
            {preview
              ? t("题包内没有可追加的独立材料。可新建比较并导入缺失分层的材料。", "No independent sources remain in this pack. Add material to a new comparison.", "題包內沒有可追加的獨立材料。可新建比較並匯入缺失分層的材料。", "추가할 독립 자료가 없습니다. 새 비교를 만들고 부족한 그룹의 자료를 가져오세요.", "追加できる独立資料がありません。新しい比較を作成し、不足した層の資料を取り込んでください。")
              : t("正在检查未运行的独立来源…", "Checking for unused sources…", "正在檢查未執行的獨立來源…", "아직 실행하지 않은 독립 출처 확인 중…", "未実行の独立出典を確認中…")}
          </p>
        )}
        {error && (
          <p role="alert">
            {error === "load" ? t("无法读取可补测材料。", "Could not read available tasks.", "無法讀取可補測材料。", "추가 평가 자료를 읽을 수 없습니다.", "追加評価資料を読み込めません。") :
              t("未确认保存结果。请先重新读取已有方案。", "Save unconfirmed. Check existing plans first.", "未確認儲存結果。請先重新讀取已有方案。", "저장 여부를 확인할 수 없습니다. 먼저 기존 계획을 다시 불러오세요.", "保存結果を確認できません。先に既存の計画を読み込み直してください。")}{" "}
            <button type="button" onClick={() => { setPreview(undefined); setError(""); reload((n) => n + 1); }}>
              {t("重新读取", "Reload", "重新讀取", "다시 불러오기", "再読み込み")}
            </button>
          </p>
        )}
      </details>
    </div>
  );
}
