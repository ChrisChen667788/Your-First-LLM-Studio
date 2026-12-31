"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { TraceReport } from "./lineage-trace";
import css from "./Handover.module.css";

export function LineageTrace({ report: r }: { report: TraceReport }) {
  const t = useInterfaceText();
  const title = t("执行轨迹", "Execution trace", "執行軌跡", "실행 추적", "実行トレース");
  const phase = {
    dispatch: t("派发", "Dispatch", "派發", "전송", "送信"),
    blocked: t("拦截", "Blocked", "攔截", "차단", "ブロック"),
    other: t("其他片段", "Other span", "其他片段", "기타 구간", "その他のスパン"),
  };
  const refs = (items: (string | number)[]) => items.map((v) => "#" + v).join(" · ");
  if (!r.bound)
    return (
      <p className={css.risk} data-lineage-trace="unbound">
        {title} ·{" "}
        {t(
          "请核对请求摘要、服务实例与调用号。",
          "Check the request digest, service instance and call ID.",
          "請核對請求摘要、服務執行個體與呼叫編號。",
          "요청 해시, 서비스 인스턴스와 호출 ID를 확인하세요.",
          "リクエストのハッシュ、サービスのインスタンスと呼び出し ID を確認してください。",
        )}
      </p>
    );
  return (
    <div data-lineage-trace="matched" className={css.path}>
      <strong>
        {title} · {r.spans.length} {t("个片段", "spans", "個片段", "개 구간", "スパン")}
      </strong>
      {r.conflicts > 0 && (
        <div className={css.risk} data-trace-conflicts={r.conflicts}>
          <p>
            {t(
              "同号内容冲突。请对照原位置，暂不合并。",
              "Conflicting IDs. Compare these source positions before combining records.",
              "同號內容衝突。請對照原位置，暫不合併。",
              "같은 ID의 내용이 다릅니다. 합치기 전에 원문 위치를 확인하세요.",
              "同じ ID の内容が異なります。統合前に元の位置を確認してください。",
            )}
          </p>
          <ul>
            {r.collisions.map((positions, i) => (
              <li key={i}>{refs(positions)}</li>
            ))}
          </ul>
        </div>
      )}
      {!r.dispatch && !r.blocked ? (
        <p>
          {t(
            "未见派发或明确拦截记录。",
            "No dispatch or explicit block recorded.",
            "未見派發或明確攔截記錄。",
            "전송 또는 명시적 차단 기록이 없습니다.",
            "送信も明示的なブロックも記録されていません。",
          )}
        </p>
      ) : (
        <p>
          {phase.dispatch} {r.dispatch || "—"} · {phase.blocked} {r.blocked || "—"}
        </p>
      )}
      <p>
        {r.incomplete
          ? t(
              "记录有缺口，无法据此计算成功率。",
              "Incomplete evidence. A success rate is unavailable.",
              "記錄有缺口，無法據此計算成功率。",
              "기록이 불완전해 성공률을 계산할 수 없습니다.",
              "記録が不完全なため成功率は算出できません。",
            )
          : t(
              "片段只能说明观测到的阶段。请另查提交回执。",
              "Spans show observed stages. Verify writes against commit receipts.",
              "片段僅顯示觀測到的階段。請另查提交回執。",
              "구간은 관측된 단계만 보여 줍니다. 실제 반영은 영수증으로 확인하세요.",
              "スパンは観測された段階を示します。確定記録は別途確認してください。",
            )}
      </p>
      <details data-trace-detail="">
        <summary>
          {t(
            "文件位置与关联",
            "Source positions and links",
            "檔案位置與關聯",
            "파일 위치와 연결",
            "ファイル上の位置と関連",
          )}
        </summary>
        <p>
          {t(
            "按文件顺序编号。小数点后为片段内的事件序号。",
            "Numbers follow file order. A dot precedes an event number within a span.",
            "依檔案順序編號。小數點後為片段內的事件序號。",
            "파일 순서에 따른 번호입니다. 점 뒤는 구간 내 이벤트 번호입니다.",
            "ファイル順の番号です。ドットの後はスパン内のイベント番号です。",
          )}
        </p>
        <ul>
          {r.spans.map((row) => (
            <li key={row.position} data-trace-span={row.position}>
              <strong>
                #{row.position} · {phase[row.phase]}
              </strong>
              {row.parent && (
                <>
                  {" "}
                  · {t("上级", "Parent", "上層", "상위", "親")} #{row.parent}
                </>
              )}
              {!!row.links.length && (
                <>
                  {" "}
                  · {t("显式关联", "Linked", "明確關聯", "명시적 연결", "明示リンク")} {refs(row.links)}
                </>
              )}
              {row.missingParent && <> · {t("缺上级", "Parent missing", "缺上層", "상위 누락", "親が未確認")}</>}
              {!!row.missingLinks && (
                <>
                  {" "}
                  · {t("关联缺失", "Missing links", "關聯缺失", "연결 누락", "リンク先が未確認")}{" "}
                  {row.missingLinks}
                </>
              )}
              {row.cycle && <> · {t("循环引用", "Parent cycle", "循環引用", "순환 참조", "循環参照")}</>}
              {row.gap && (
                <>
                  {" "}
                  ·{" "}
                  {t(
                    "采样不明或记录有丢失",
                    "Sampling unconfirmed or data dropped",
                    "取樣不明或記錄有遺失",
                    "샘플링 미확인 또는 기록 손실",
                    "サンプリング未確認または欠落あり",
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
