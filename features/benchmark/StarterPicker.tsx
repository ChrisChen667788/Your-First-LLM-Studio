"use client";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { APP_LOCALES, type AppLocale } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import type { UpgradePoolCase } from "./upgrade-planner";
import { starterPack, starterSelection, type StarterKind } from "./starter-packs";

const languageNames = { "zh-CN": "简体中文", en: "English", "zh-TW": "繁體中文", ko: "한국어", ja: "日本語" };
const select = "block w-full min-w-0 rounded-lg border border-[var(--control)] bg-[var(--paper)] p-2 text-sm";

function GradingTrial({ item }: { item: UpgradePoolCase }) {
  const t = useInterfaceText();
  const [answer, setAnswer] = useState("");
  const [tested, setTested] = useState(false);
  const rule = item.jsonRule!;
  const field = rule.fields[0];
  const expected = JSON.stringify({ [field.key]: field.equals });
  const result = tested ? evaluatePersonalJson(answer, rule, "offline-sandbox") : null;
  const failure = result?.evaluation?.checks?.find(check => check.status === "fail");
  function replace(v: string) { setAnswer(v); setTested(false); }
  return <details className="rounded-lg border border-[var(--line)] p-3">
    <summary className="cursor-pointer text-[var(--blue)]">{t("查看原题，离线试判", "Inspect a task and try scoring offline", "檢視原題，離線試判", "문제 보기 및 오프라인 채점", "原文を見てオフラインで採点")}</summary>
    <p dir="auto" lang={item.language?.input} className="my-2 whitespace-pre-wrap">{item.prompt}</p>
    <label className="block">{t("试填回答，仅在本页检查", "Sample answer, checked only on this page", "試填回答，僅在本頁檢查", "테스트 답변, 이 페이지에서만 확인", "試しに回答を入力。このページ内でのみ確認") }
      <textarea className={select} value={answer} onChange={event => replace(event.target.value)} maxLength={2000} dir="auto" rows={2} spellCheck={false} />
    </label>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className="analysis-action" disabled={!answer.trim()} onClick={() => setTested(true)}>{t("试判回答", "Check answer", "試判回答", "답변 확인", "回答を採点")}</button>
      <button type="button" className="analysis-action" onClick={() => replace(expected)}>{t("填入参考答案", "Use answer key", "填入參考答案", "정답 입력", "正解を入力")}</button>
      <button type="button" className="analysis-action" onClick={() => replace(JSON.stringify({[field.key]:field.equals, note:"…"}))}>{t("增加多余字段", "Try an extra field", "增加多餘欄位", "추가 필드 시험", "余分な項目を追加")}</button>
      {answer && <button type="button" className="analysis-action" onClick={() => replace("")}>{t("清空", "Clear", "清空", "지우기", "消去")}</button>}
    </div>
    <div role="status" className="mt-2">
      {result && (result.passed ? t("规则通过。试判不计入模型成绩。", "Passed. Practice answers never count toward model scores.", "規則通過。試判不計入模型成績。", "통과했습니다. 연습은 모델 점수에 반영되지 않습니다.", "合格です。練習結果はモデルの成績に含みません。")
        : failure?.kind === "parse" ? t("请只填一个 JSON 对象，不用代码围栏或重复键。", "Use one JSON object without code fences or duplicate keys.", "請只填一個 JSON 物件，不用程式碼圍欄或重複鍵。", "코드 블록이나 중복 키 없이 JSON 객체 하나만 입력하세요.", "コードブロックや重複キーを使わず JSON オブジェクトを1つ入力してください。")
        : failure?.kind === "keys" ? t("只保留这个字段", "Keep only this field", "只保留這個欄位", "이 필드만 유지", "この項目のみ残してください") + " · " + field.key
        : failure?.kind === "type" ? t("字段类型应为", "Expected type", "欄位類型應為", "필드 유형", "必要な型") + " · " + field.type
        : result.passed === false ? t("字段值不符，核对原题后再试。", "Value mismatch. Check the prompt and try again.", "欄位值不符，核對原題後再試。", "값이 다릅니다. 문제를 확인하고 다시 시도하세요.", "値が異なります。原文を確認してください。")
        : t("需人工复核数值精度。", "Review numeric precision manually.", "需人工複核數值精度。", "숫자 정밀도를 직접 확인하세요.", "数値の精度を手動で確認してください。"))}
    </div>
  </details>;
}

export function StarterPicker({ apply, blocked, catalogReady }: {
  catalogReady: boolean;
  apply: (selection: ReturnType<typeof starterSelection>) => Promise<boolean>;
  blocked: boolean;
}) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const box = useRef<HTMLDetailsElement>(null);
  const [language, setLanguage] = useState<AppLocale>();
  const [kind, setKind] = useState<StarterKind>("meetings");
  const [index, setIndex] = useState(0);
  const [single, setSingle] = useState(false);
  const [rounds, setRounds] = useState<1 | 3>(1);
  const [waiting, setWaiting] = useState(false);
  const pack = useMemo(() => starterPack(language ?? locale, kind), [locale, language, kind]);
  const selection = starterSelection(pack, single ? index : null, rounds);
  const item = pack.cases[index];
  useEffect(() => {
    function open() {
      if (window.location.hash !== "#starter-pack" || !box.current) return;
      box.current.open = true;
      box.current.querySelector("summary")?.focus({ preventScroll: true });
      box.current.scrollIntoView({ block: "start", behavior:"instant" });
    }
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  useEffect(() => {
    // An empty catalog expands the recorded example above us after navigation.
    // Realign the deep link only if the user has not moved on or closed it.
    const panel = box.current;
    if (!catalogReady || !panel?.open || location.hash !== "#starter-pack") return;
    const frame = requestAnimationFrame(() => {
      if (panel.open && panel.querySelector("summary") === document.activeElement)
        panel.scrollIntoView({block:"start",behavior:"instant"});
    });
    return () => cancelAnimationFrame(frame);
  }, [catalogReady]);
  return <details id="starter-pack" ref={box} className="analysis-pane scroll-mt-24">
    <summary className="cursor-pointer"><span className="analysis-title"><StudioIcon name="file" size={16}/>{t("直接试用示例题包", "Try a starter pack", "直接試用範例題組", "예제 문제 세트 사용", "サンプル問題を試す")}</span></summary>
    <fieldset disabled={waiting} className="mt-3 min-w-0 space-y-3">
      <p className="analysis-note">{t("合成材料，按已见题处理。译本与原文共用来源。仅设置题包和预算，稍后确认才运行。", "Fictional tasks count as seen. Translations share their sources. This sets tasks and budget only. Review before running.", "模擬資料視為已見題。譯本與原文共用來源。僅設定題組和預算，稍後確認才執行。", "가상 자료는 기존 문제로 처리됩니다. 번역본은 원문과 출처가 같습니다. 문제와 예산만 설정하며 실행 전에 다시 확인합니다.", "架空の課題は既出扱いです。翻訳は同一出典です。ここでは課題と予算のみ設定し、実行前に確認します。")}</p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0">{t("题目语言", "Task language", "題目語言", "문제 언어", "課題の言語")}
          <select value={language ?? locale} className={select} onChange={e => setLanguage(e.target.value as AppLocale)}>
            {APP_LOCALES.map(tag => <option key={tag} value={tag} lang={tag}>{languageNames[tag]}</option>)}
          </select>
        </label>
        <label className="min-w-0">{t("任务类型", "Task type", "任務類型", "문제 유형", "課題の種類")}
          <select className={select} value={kind} onChange={e => { setKind(e.target.value as StarterKind); setIndex(0); }}>
            <option value="meetings">{t("会议改期", "Meeting changes", "會議改期", "회의 일정 변경", "会議日程の変更")}</option>
            <option value="orders">{t("订单字段核对", "Order fields", "訂單欄位核對", "주문 필드 확인", "注文項目の確認")}</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label>{t("浏览题目", "Browse tasks", "瀏覽題目", "문제 보기", "課題を見る")}{" "}
          <select value={index} className="rounded-lg border border-[var(--control)] p-2" onChange={e => setIndex(Number(e.target.value))}>
            {pack.cases.map((row, i) => <option key={row.caseId} value={i}>{i+1} / {pack.cases.length} · {row.jsonRule!.fields[0].key}</option>)}
          </select>
        </label>
        <label className="p-1"><input type="checkbox" checked={single} onChange={e => setSingle(e.target.checked)}/> {t("只用当前题", "Use this task only", "只用目前這題", "이 문제만 사용", "この課題のみ")}</label>
        <label className="p-1"><input type="checkbox" checked={rounds === 3} onChange={e => setRounds(e.target.checked ? 3 : 1)}/> {t("每题跑三轮", "Repeat each task 3 times", "每題跑三輪", "각 문제 3회 반복", "各問題を3回反復")}</label>
      </div>
      <GradingTrial key={[language ?? locale, kind, index].join("/")} item={item}/>
      <div className="analysis-head">
        <span role="status">{selection.pack.cases.length} × 2 × {rounds} = {selection.calls} {t("次调用预算", "planned calls", "次呼叫預算", "회 호출 예정", "回の呼び出し予定")}</span>
        <button type="button" className="analysis-action" disabled={waiting || blocked} onClick={async () => {
          setWaiting(true);
          try {
            if (await apply(selection)) {
              if (box.current) box.current.open = false;
              document.getElementById("upgrade-tasks")?.focus();
            }
          } finally { setWaiting(false); }
        }}>{t("使用这组题和预算", "Use tasks and budget", "使用這組題和預算", "문제 및 예산 적용", "課題と予算を適用")}</button>
      </div>
    </fieldset>
  </details>;
}
