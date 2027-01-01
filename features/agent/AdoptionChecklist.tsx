import { revisionWords } from "./revision-copy";
import { impactWords } from "./adoption-impact-copy";
import { workCopy } from "./workload-copy";
import type { Check } from "./adoption-types";
import css from "./Continuation.module.css";

export function AdoptionChecklist({
  locale,
  checks,
  task,
  onClear,
}: {
  locale: string;
  checks: Check[];
  task?: string;
  onClear: () => void;
}) {
  const c = workCopy(locale),
    w = impactWords(locale);
  return (
    <aside className={css.box} data-ad-checklist="">
      <strong>
        {c.t("本次复测必查", "Retest checks", "本次複測必查", "재검사 항목", "再テストの確認項目")} · {task}
      </strong>
      {checks.map((x, i) => (
        <p key={i}>
          {w.stage[x.stage]} · {w.condition[x.condition]}
          {x.material && " · " + revisionWords(locale).supply[x.material]}
          {x.batch && (
            <span data-ad-batch="">
              {" "}
              ·{" "}
              {[
                x.batch.mode === "both"
                  ? c.t("明细与小计", "Details and subtotals", "明細與小計", "상세 및 소계", "明細と小計")
                  : x.batch.mode === "details"
                    ? c.t("明细", "Details", "明細", "상세", "明細")
                    : c.t("小计", "Subtotals", "小計", "소계", "小計"),
                x.batch.statement?.distinguish &&
                  c.t(
                    "区分引用与实际交付",
                    "Distinguish quotes from delivery",
                    "區分引述與實際交付",
                    "인용과 실제 제출 구분",
                    "引用と提出内容を区別",
                  ),
                x.batch.statement?.clarify &&
                  c.t(
                    "先问撤回对象",
                    "Clarify the withdrawal target",
                    "先問撤回對象",
                    "철회 대상을 먼저 확인",
                    "撤回対象を先に確認",
                  ),
                x.batch.statement &&
                  (x.batch.statement.source === "receipt"
                    ? c.t(
                        "以签收凭证为准",
                        "Require a receipt",
                        "以簽收憑證為準",
                        "수령 증빙 필요",
                        "受領証が必要",
                      )
                    : x.batch.statement.source === "mail"
                      ? c.t(
                          "核实原邮件",
                          "Verify original email",
                          "核實原郵件",
                          "원본 메일 확인",
                          "元のメールを照合",
                        )
                      : c.t(
                          "核实聊天原文",
                          "Verify original chat",
                          "核實聊天原文",
                          "채팅 원문 확인",
                          "チャット原文を照合",
                        )),
                x.batch.changes?.withdraw &&
                  c.t(
                    "检查冲销与撤回",
                    "Verify reversals and withdrawals",
                    "檢查沖銷與撤回",
                    "취소·철회 확인",
                    "取消・撤回を確認",
                  ),
                x.batch.changes?.crossPeriod &&
                  c.t(
                    "检查跨期签收与在途",
                    "Verify cutoffs and in-transit items",
                    "檢查跨期簽收與在途",
                    "기간별 수령·운송 확인",
                    "期をまたぐ受領と輸送中の数量を確認",
                  ),
                x.batch.changes &&
                  (x.batch.changes.deduct === "return"
                    ? c.t(
                        "退回发出时扣减",
                        "Deduct when sent back",
                        "退回寄出時扣減",
                        "반송 시 차감",
                        "返送時に控除",
                      )
                    : c.t(
                        "退回完成时扣减",
                        "Deduct on return receipt",
                        "退回完成時扣減",
                        "반송 완료 시 차감",
                        "返品完了時に控除",
                      )),
                x.batch.citations && c.t("引用", "Citations", "引用", "인용", "参照"),
                x.batch.critical &&
                  c.t(
                    "重选关键行",
                    "Re-select critical rows",
                    "重選關鍵列",
                    "필수 행 다시 선택",
                    "必須行を再選択",
                  ),
                x.batch.subtotal &&
                  c.t(
                    "重选必交小计",
                    "Re-select required subtotals",
                    "重選必交小計",
                    "필수 소계 다시 선택",
                    "必須小計を再選択",
                  ),
                x.batch.splits && c.t("核对拆分", "Check splits", "核對拆分", "분할 확인", "分割を確認"),
                x.batch.rounding === "unknown"
                  ? c.t("舍入待定", "Confirm rounding", "捨入待定", "반올림 확인", "丸めを確認")
                  : x.batch.rounding === "line"
                    ? c.t("逐行舍入", "Round each line", "逐列捨入", "행별 반올림", "行ごとに丸める")
                    : c.t("合计后舍入", "Round the sum", "加總後捨入", "합계 반올림", "合算後に丸める"),
                c.t("小数位", "Decimal places", "小數位", "소수 자릿수", "小数桁") + " " + x.batch.precision,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </p>
      ))}
      <small>{w.resupply}</small>
      <button type="button" className="cc-link" onClick={onClear}>
        {c.undo}
      </button>
    </aside>
  );
}
