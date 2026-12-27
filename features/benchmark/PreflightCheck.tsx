"use client";

import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PersonalJsonRule } from "@/lib/agent/types";
import { clipExercise, privateRuleDrill, probePrivateRule, startCalibration, type Hint, type ProbeKind, type Expectation } from "./private-preflight";
import css from "./PrivatePreflight.module.css";

export function useHintNames():Record<Hint,string> {
  const t=useInterfaceText();
  return {
    context:t("可能依赖前文","May need prior context","可能依賴前文","앞 문맥 필요 가능성","前提が必要な可能性"),
    priorAnswer:t("历史回答混入","Prior answer included","混入先前回答","기존 답변 포함","以前の回答を含む"),
    system:t("旧系统指令","Old system instructions","舊系統指令","이전 시스템 지시","以前のシステム指示"),
    tool:t("大段工具结果","Large tool result","大段工具結果","긴 도구 결과","長いツール出力"),
    template:t("聊天模板标记","Chat template markers","聊天範本標記","채팅 템플릿 표식","チャットの制御記号"),
    missingDocument:t("提及附件，未见编号段落","Attachment without numbered text","提及附件，無編號段落","첨부 언급, 번호 문단 없음","添付への言及、番号付き本文なし"),
    duplicate:t("段号或段落重复","Repeated number or passage","段號或段落重複","번호 또는 문단 중복","番号・段落の重複"),
    sequence:t("段号不连续","Nonsequential numbering","段號不連續","문단 번호 불연속","段落番号の飛び"),
    staleQuote:t("引用判据与原段不符","Expected quote absent","引用判準與原段不符","기준 인용문 없음","指定された引用が見つからない"),
    unsupported:t("引用不含参考答案","Quote lacks reference answer","引用不含參考答案","인용문에 기준 답 없음","引用に基準回答なし"),
    shared:t("不同来源共用相同段落","Passage shared across sources","不同來源共用段落","다른 출처에 같은 문단","別の出典で同じ段落"),
    gap:t("原文有省略标记","Omission in source","原文有省略標記","원문 생략 표식","原文に省略記号"),
    fence:t("代码块未闭合","Unclosed code block","程式碼區塊未閉合","닫히지 않은 코드 블록","閉じていないコードブロック"),
    noFormat:t("规则要求 JSON，题面未注明","JSON rule without JSON instruction","規則要求 JSON，題目未註明","JSON 규칙만 있고 지시 없음","JSON 判定だが明示なし"),
    noKeys:t("部分字段未在题面出现","Field names absent from task","部分欄位未見於題目","일부 필드명이 문항에 없음","項目名の記載漏れ"),
    noRule:t("提及 JSON，仍需人评","JSON mentioned, manual grading","提及 JSON，仍需人評","JSON 언급, 수동 검토 필요","JSON に言及、手動評価"),
    shapeOnly:t("只判结构，未要求特定值","Structure only, no value check","只判結構，未指定值","구조만 채점, 값 기준 없음","構造のみ、値の指定なし"),
    location:t("路径或带参数的网址","Path or URL with parameters","路徑或含參數的網址","경로 또는 쿼리 포함 주소","パス・引数付き URL"),
    invisible:t("不可见方向或分隔符","Hidden direction or separator","隱藏方向或分隔符","보이지 않는 방향·구분 기호","不可視の方向・区切り記号"),
  };
}

export function ClipCheck({text}:{text:string}) {
  const t=useInterfaceText();
  const [a,setA]=useState("");
  const [b,setB]=useState("");
  const [line,setLine]=useState("1");
  const [keep,setKeep]=useState<"head"|"tail">("head");
  const result=clipExercise(text,line,a,b,keep);
  return <details className={css.sub} data-clip-check="">
    <summary>{t("如果只保留部分题面","If only part of the prompt remains","若只保留部分題目","일부만 남을 경우","入力が一部しか残らない場合")}</summary>
    <p>{t("选一行必要前提，分别假设两侧能保留多少个 Unicode 字符。只模拟字符范围，不等于 token 数或实际截断，不修改题目。",
      "Pick an essential line and set hypothetical Unicode character limits. This is a range exercise only. It cannot measure tokens or actual truncation and leaves tasks untouched.",
      "選一行必要前提，假設兩側能保留的 Unicode 字元數。只模擬範圍，無法測得 token 數或實際截斷，也不修改題目。",
      "필수 줄과 양쪽 가상의 유니코드 문자 수를 지정하세요. 토큰 수나 실제 잘림을 측정할 수 없으며 문항은 유지됩니다.",
      "必要な行と両側で保持する Unicode 文字数を仮定します。トークン数や実際の切り捨ては測定できません。問題は変えません。")}</p>
    <div className={css.grid}>
      <label>{t("必要行号","Essential line","必要行號","필수 줄 번호","必要な行番号")}
        <input value={line} data-line="" inputMode="numeric" maxLength={7} onChange={e=>setLine(e.target.value)}/>
      </label>
      <label>{t("保留位置","Keep","保留位置","유지 위치","残す位置")}
        <select value={keep} data-keep="" onChange={e=>setKeep(e.target.value as typeof keep)}>
          <option value="head">{t("开头","Beginning","開頭","앞부분","先頭")}</option>
          <option value="tail">{t("末尾","End","末尾","끝부분","末尾")}</option>
        </select>
      </label>
      {[a,b].map((v,i)=><label key={i}>{i?"B":"A"} · {t("保留字符数","Characters kept","保留字元數","유지할 문자 수","保持文字数")}
        <input value={v} data-limit={i?"B":"A"} inputMode="numeric" maxLength={7} onChange={e=>(i?setB:setA)(e.target.value)}/>
      </label>)}
    </div>
    <div role="status">
      {result ? <>
        <p>{t("完整保留此行至少需要","Minimum to keep the entire line","完整保留此行至少需要","전체 줄 보존에 필요한 최소치","この行の保持に必要な最小値")} · {result.required}</p>
        {[result.first,result.second].map((s,i)=><p key={i} data-line-kept={i?"B":"A"}>
          <b>{i?"B":"A"} · {s.kept}/{result.total}</b>{" · "}
          {s.whole ? t("完整","Intact","完整","온전함","完全") : s.kept ?
            t("残缺","Partial","殘缺","일부","一部") : t("整行丢失","Lost","整行遺失","전체 누락","欠落")}
          {" · "}{t("题面共丢失","Total dropped","題目共遺失","전체 손실","全体の欠落数")} {s.dropped}
        </p>)}
      </> : !!(a && b) && <p>{t("请输入有效的非空行号和字符数（1–1048576）。",
        "Choose a nonempty line and positive limits up to 1048576.","請輸入有效的非空行號與字元數（1–1048576）。",
        "빈 줄을 제외하고 문자 수를 1~1048576으로 입력하세요.","空でない行と文字数（1～1048576）を指定してください。")}</p>}
    </div>
  </details>;
}

export function FormatCheck({rule}:{rule:PersonalJsonRule}) {
  const t=useInterfaceText();
  const [open,setOpen]=useState(false);
  const result=useMemo(()=>open ? probePrivateRule(rule) : null,[open,rule]);
  const labels={
    valid:t("符合规则的示例","Matching object","符合規則的範例","규칙에 맞는 예시","条件を満たす例"),
    extra:t("多一个思考字段","Extra reasoning field","多一個思考欄位","추론 필드 추가","推論項目を追加"),
    thinking:t("只有思考字段","Reasoning field only","只有思考欄位","추론 필드만","推論項目のみ"),
    clipped:t("格式正确但达到生成上限","Valid object at output limit","格式正確但達到生成上限","올바른 형식이나 출력 한도 도달","正しい形式で出力上限に到達"),
    fenced:t("包在代码块中","Inside a code block","包在程式碼區塊中","코드 블록 안","コードブロック付き"),
  };
  return <details className={css.sub} data-rule-check="" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("离线试验 JSON 规则","Test JSON rules offline","離線試驗 JSON 規則","오프라인 JSON 규칙 검사","オフラインで JSON 規則を確認")}</summary>
    <p>{t("用当前判分器检验合成答案。不会调用模型，不展示参考值，也不计入成绩。",
      "Synthetic answers use the current scorer. No model call, reference preview or recorded score.",
      "以目前評分器檢驗合成答案。不呼叫模型、不顯示參考值、不計入成績。",
      "합성 응답을 현재 기준으로 검사합니다. 모델 호출, 기준값 표시, 성적 기록이 없습니다.",
      "現在の採点器で合成回答を確認します。モデル呼び出し、基準値の表示、成績への反映はありません。")}</p>
    {open && (result ? <><dl className={css.list}>{(Object.keys(result) as (keyof typeof labels)[]).map(key=>
      <div key={key}><dt>{labels[key]}</dt><dd data-probe={key} data-pass={String(result[key])}>
        {result[key]===null ? t("不可判","Unscored","無法判定","채점 불가","採点不可") : result[key] ?
          t("通过","Pass","通過","통과","合格") : t("不通过","Fail","未通過","미통과","不合格")}
      </dd></div>)}</dl><CalibrateRule rule={rule}/></> :
      <p>{t("请使用 1–64 个字段，示例最多 12000 字符。","Use 1–64 fields and samples up to 12000 characters.",
        "請用 1–64 個欄位，範例最多 12000 字元。","필드 1~64개, 예시 12000자 이내로 제한합니다.","項目数は 1～64、例は 12000 文字までです。")}</p>)}
  </details>;
}

function CalibrateRule({rule}:{rule:PersonalJsonRule}) {
  const t=useInterfaceText();
  const [active,setActive]=useState(false);
  return <>
    <button type="button" className="analysis-action" data-calibrate="" aria-expanded={active}
      onClick={()=>setActive(!active)}>
      {active ? t("结束并清空演练","End and clear rehearsal","結束並清除演練","연습 종료 및 초기화","演習を終了して消去") :
        t("逐字段检查误判","Check each field for misgrading","逐欄位檢查誤判","필드별 오판 확인","項目別に誤判定を確認")}
    </button>
    {active && <Drill rule={rule}/>}
  </>;
}

function Drill({rule}:{rule:PersonalJsonRule}) {
  const t=useInterfaceText();
  const [state,set]=useState(()=>startCalibration(rule));
  const [filter,show]=useState("all");
  const report=useMemo(()=>privateRuleDrill(rule,state),[rule,state]);
  if (!report) return null;
  const {index,expectations}=state;
  const titles:Record<ProbeKind,string>={
    reordered:t("换行并倒排字段","Reformatted, keys reversed","換行並反排列欄位","줄바꿈 및 역순 정렬","改行と項目の逆順"),
    extra:t("多一个字段","Extra field","多一個欄位","필드 추가","余分な項目"),
    duplicate:t("同名键，后值正确","Duplicate, correct last","同名鍵，後值正確","중복 키, 마지막 값 정답","重複キー、後の値が正解"),
    missing:t("缺少所选字段","Selected field missing","缺少所選欄位","선택한 필드 누락","選択項目が欠落"),
    wrongType:t("字段类型错误","Wrong field type","欄位型別錯誤","필드 유형 오류","型の誤り"),
    changed:t("同类型改值","Different value, same type","同型別改值","같은 유형, 다른 값","同じ型で値を変更"),
    fenced:t("代码块包裹","Code fence","程式碼區塊","코드 블록","コードブロック"),
    malformed:t("末尾多一个逗号","Trailing comma","結尾多一個逗號","후행 쉼표","末尾の余分なカンマ"),
    clipped:t("达到输出上限","Output limit reached","達輸出上限","출력 한도 도달","出力上限に到達"),
  };
  const current=t("原规则","Original","原規則","원래 규칙","元の規則");
  const revised=t("试改","Trial","試改","변경안","変更案");
  const intended=t("我的预期","I expect","我的預期","내 예상","期待する結果");
  const unexpected=t("意外通过","Unexpected passes","意外通過","예상 밖 통과","予想外の合格");
  const mismatch=t("与预期不符","Mismatches","與預期不符","예상 불일치","予想との不一致");
  const skipped=t("跳过","Skipped","略過","건너뜀","対象外");
  const verdict=(outcome:Expectation)=>outcome===null ? t("不可判","Unscored","無法判定","채점 불가","採点不可") :
    outcome ? t("通过","Pass","通過","통과","合格") : t("不通过","Fail","未通過","미통과","不合格");
  const visible=report.rows.filter(r=>filter==="all" || (filter==="pass" ? r.unexpectedPass : r.mismatch));
  const field=rule.fields[index];
  return <section data-rule-drill="" className={css.task} aria-label={t("反例演练","Rule rehearsal","反例演練","반례 연습","反例の演習")}>
    <p>{t("合成样例默认仅首项应通过，达到上限则不可判。可逐项调整预期。试改只在这里生效，不修改题目、判分规则或成绩。",
      "By default only the first example should pass. A clipped reply is unscored. Set your own expectations. Trials never change tasks, grading rules or scores.",
      "合成範例預設僅首項應通過，達到上限則無法判定。可逐項調整預期。試改只在此生效，不改變題目、評分規則或成績。",
      "기본 예상은 첫 예시만 통과하며 잘린 응답은 채점 불가입니다. 예상을 조정하세요. 연습은 문항, 규칙, 점수를 변경하지 않습니다.",
      "初期設定は最初の例だけ合格、出力上限では採点不可です。期待する結果を調整できます。問題や採点規則、成績は変わりません。")}</p>
    <div className={css.grid}>
      <label>{t("规则中的字段次序","Field in rule order","規則中的欄位順序","규칙 내 필드 순서","規則の項目順")}
        <select data-drill-field="" value={index} onChange={e=>{
          set({...state,index:Number(e.target.value),zero:false}); show("all");
        }}>
          {rule.fields.map((f,i)=><option key={i} value={i}>#{i+1} · {f.type}</option>)}
        </select>
      </label>
      <label>{t("筛选原规则结果","Filter original results","篩選原規則結果","원래 결과 필터","元の結果の絞り込み")}
        <select data-drill-filter="" value={filter} onChange={e=>show(e.target.value)}>
          <option value="all">{t("全部样例","All samples","全部範例","모든 예시","すべての例")}</option>
          <option value="pass">{unexpected} · {report.unexpected}</option>
          <option value="mismatch">{mismatch} · {report.mismatches}</option>
        </select>
      </label>
    </div>
    <p data-drill-basis={report.valueCheck}>#{index+1} · {report.valueCheck==="type" ?
      t("只核对类型。若需判内容，请在原题指定参考值。","Type only. Set a reference in the source to check content.",
        "僅核對型別。若要判內容，請在原題指定參考值。","유형만 확인합니다. 내용은 원문에 기준값을 지정하세요.","型のみ確認。内容を判定するには元の問題で基準値を指定してください。") :
      report.valueCheck==="amount" ? t("按金额容差判定。改值时优先尝试半个容差。","Amount tolerance. The change tries half the tolerance first.",
        "依金額容差判定。改值時先嘗試半個容差。","금액 허용 오차의 절반을 우선 적용합니다.","金額の許容差を使用。まず許容差の半分だけ変えます。") :
      t("核对类型和参考值。","Checks type and value.","核對型別與參考值。","유형과 기준값을 확인합니다.","型と基準値を確認します。")}
      {" "}{report.allowExtra ? t("原规则允许额外字段。","Original allows extra fields.","原規則允許額外欄位。","기존 규칙은 추가 필드를 허용합니다.","元の規則は追加項目を許可します。") :
        t("原规则拒绝额外字段。","Original rejects extra fields.","原規則拒絕額外欄位。","기존 규칙은 추가 필드를 거부합니다.","元の規則は追加項目を拒否します。")}</p>
    <div className={css.actions}>
      <label><input data-drill-exact="" type="checkbox" checked={state.exact} onChange={e=>set({...state,exact:e.target.checked})}/> {revised} · {t("拒绝额外字段","Reject extra fields","拒絕額外欄位","추가 필드 거부","追加項目を拒否")}</label>
      {!!field.amount?.tolerance && <label><input data-drill-zero="" type="checkbox" checked={state.zero} onChange={e=>set({...state,zero:e.target.checked})}/> {revised} · {t("本字段零容差","Zero tolerance here","本欄位零容差","선택 필드 오차 0","選択項目の許容差をゼロに")}</label>}
    </div>
    <p role="status" data-drill-count={report.unexpected}>{unexpected} · {report.unexpected} / {report.tested}
      {" · "}{mismatch} · {current} {report.mismatches} → {revised} {report.after}
      {report.tested<report.rows.length && <> · {t("已跳过无同类型替代值或过长的样例。","No same-type alternative or oversized sample skipped.",
        "已略過無同型別替代值或過長的範例。","동일 유형 대체값이 없거나 너무 긴 예시를 제외했습니다.","同じ型で別の値がない場合や長過ぎる例は除外しました。")}</>}
    </p>
    {!visible.length && <p>{t("没有匹配的样例。","No matching samples.","沒有符合的範例。","일치하는 예시가 없습니다.","該当する例はありません。")}</p>}
    {visible.map(row=><div className={css.drill} key={row.kind} data-drill-row={row.kind}>
      <span>{titles[row.kind]}{row.unexpectedPass && <strong> · {unexpected}</strong>}</span>
      {row.skipped ? <span>{skipped}</span> : <>
        <label>{intended}
          <select data-drill-expect="" aria-label={titles[row.kind]+" · "+intended} value={String(row.expected)}
            onChange={e=>{
              const v=e.target.value;
              const next=expectations.slice();
              next[index]={...expectations[index],[row.kind]:v==="null" ? null : v==="true"};
              set({...state,expectations:next});
            }}>
            {[true,false,null].map(value=><option value={String(value)} key={String(value)}>{verdict(value)}</option>)}
          </select>
        </label>
        <span data-original={String(row.actual)}>{current}<b>{verdict(row.actual)}</b></span>
        <span data-candidate={String(row.candidate)}>{revised}<b>{verdict(row.candidate)}</b></span>
      </>}
    </div>)}
  </section>;
}
