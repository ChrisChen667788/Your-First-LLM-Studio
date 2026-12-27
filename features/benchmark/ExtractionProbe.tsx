"use client";

import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ReceiptWorkspace } from "./ReceiptWorkspace";
import { PairCommand } from "./PairCommand";
import { useWords, FieldResult } from "./ReceiptLabels";
import { services, type LoadService } from "./local-load";
import {
  extractionReview, extractionVerdict, syntheticTrial, trialNames,
  type ExtractionPolicy, type ExtractionReport, type TrialName,
} from "./extraction-probe";
import pane from "./DeviceInsight.module.css";
import css from "./ResponseTrace.module.css";
import controls from "./LocalLoadPanel.module.css";
import layout from "./extraction-probe.module.css";

function Trial() {
  const t=useInterfaceText();
  const w=useWords();
  const [task,pick]=useState(1);
  const [variant,setVariant]=useState<TrialName>("original");
  const names:Record<TrialName,string>={
    original:t("完整对象","Complete object","完整物件","전체 객체","完全なオブジェクト"),
    optional:w.omitted, reorder:w.reordered, duplicate:w.duplicate, extra:w.extra,
    array:t("顶层数组","Top-level array","最外層陣列","최상위 배열","最上位が配列"),
    type:t("金额写成字符串","Amount as string","金額寫成字串","문자열 금액","金額を文字列に"),
    missing:t("删掉备注","Omit note","移除備註","메모 삭제","備考を削除"),
    null:t("备注填 null","Set note to null","備註填 null","메모를 null로","備考を null に"),
    amount:t("金额按分填","Use cents","金額改填分","금액을 100배로","金額を100倍に"),
    precision:t("保留三位小数","Three decimals","保留三位小數","소수점 셋째 자리","小数3桁"),
    unit:w.unit,case:w.case,enum:w.enum,
    truncated:t("达到输出上限","Hit output limit","達輸出上限","출력 한도 도달","出力上限到達"),
  };
  const sample=syntheticTrial(task,variant);
  return <details className={css.instructions} data-extraction-trial="">
    <summary>{t("演练合成答案 · 不调用模型","Try synthetic replies · No model calls","演練合成答案 · 不呼叫模型","합성 응답 연습 · 모델 호출 없음","合成回答で練習 · モデル呼び出しなし")}</summary>
    <div className={pane.box}>
      <label>{w.task}
        <select value={task} onChange={e=>pick(+e.target.value)}>
          {[1,2,3,4].map(n=><option key={n} value={n}>#{n}</option>)}
        </select>
      </label>
      <label>{t("只改一处","Change one thing","只改一處","한 곳만 변경","一か所変更")}
        <select value={variant} data-trial-kind="" onChange={e=>setVariant(e.target.value as TrialName)}>
          {trialNames.map(k=><option key={k} value={k}>{names[k]}</option>)}
        </select>
      </label>
    </div>
    <div role="status">
      <p>{t("参考对象","Reference","參考物件","기준 객체","基準の回答")}</p>
      <code className={controls.command} dir="ltr">{syntheticTrial(task,"original").text}</code>
      <p>{t("演练对象","Trial","演練物件","연습 객체","練習用の回答")}</p>
      <code className={controls.command} dir="ltr">{sample.text}</code>
      <div className={layout.line}>
        <span data-trial-strict={String(sample.strict)}>{w.strict} · {sample.strict?w.ok:w.miss}</span>
        <span data-trial-relaxed={String(sample.relaxed)}>{w.relaxed} · {sample.relaxed?w.ok:w.miss}</span>
      </div>
      <span data-trial-issue=""><FieldResult grade={sample.result}/></span>
    </div>
  </details>;
}

function Prepare() {
  const t=useInterfaceText();
  const w=useWords();
  const [service,change]=useState<LoadService>("ollama");
  const [rounds,setRounds]=useState(1);
  const [file,setFile]=useState("");
  const names={"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM"};
  const filename=()=>"extraction-"+Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(16).padStart(8,"0")).join("")+".json";
  return <details className={css.instructions} data-extraction-setup="">
    <summary>{t("生成本机抽取命令","Prepare a local extraction test","產生本機擷取指令","로컬 추출 명령 만들기","ローカル抽出コマンドを作成")}</summary>
    <div className={pane.box}>
      <label>{t("本机服务","Local service","本機服務","로컬 서비스","ローカルサービス")}
        <select value={service} onChange={e=>{change(e.target.value as LoadService); setFile("");}}>
          {services.map(s=><option key={s} value={s}>{names[s]}</option>)}
        </select>
      </label>
      <label>{w.round}
        <select value={rounds} onChange={e=>{setRounds(+e.target.value);setFile("");}}>
          {[1,2].map(n=><option key={n} value={n}>{n} · {n*8} {t("次请求","requests","次請求","요청","件")}</option>)}
        </select>
      </label>
    </div>
    <p>{t("在项目根目录替换 MODEL_ID，使用 Node 22。默认仅预览。重复运行请更换文件名，已有文件会阻止测试。",
      "Replace MODEL_ID at the project root using Node 22. Preview by default. Choose a new file for each run. Existing files stop the test.",
      "在專案根目錄替換 MODEL_ID，使用 Node 22。預設僅預覽。重跑請換檔名，已有檔案會阻止測試。",
      "프로젝트 루트에서 MODEL_ID를 바꿔 Node 22로 실행하세요. 기본은 미리보기입니다. 기존 파일이 있으면 중단하므로 매번 새 이름을 사용하세요.",
      "プロジェクト直下で MODEL_ID を置換し Node 22 を使います。既定はプレビュー。既存ファイルがあると停止するので毎回別名にしてください。")}</p>
    <div className={pane.flex}>
      <label><input type="checkbox" checked={!!file} onChange={e=>setFile(e.target.checked?filename():"")}/>
        {t("显示执行命令 · 最长 5 分钟","Show run command · 5 min budget","顯示執行指令 · 上限 5 分鐘","실행 명령 표시 · 최대 5분","実行コマンドを表示 · 上限5分")}</label>
      {file && <button type="button" className="analysis-action" onClick={()=>setFile(filename())}>
        {t("换一个文件名","New filename","換個檔名","새 파일 이름","別名を生成")}</button>}
    </div>
    <p>{t("v2 记录服务协议和已知上下文长度。如需旧版匿名报告，单次命令请加 --format v1。",
      "v2 includes the service protocol and known context sizes. Add --format v1 to a single run for the older anonymous report.",
      "v2 記錄服務協定及已知上下文長度。需要舊版匿名報告時，單次指令請加 --format v1。",
      "v2는 서비스 프로토콜 및 확인된 컨텍스트 크기를 기록합니다. 기존 익명 보고서는 단일 실행에 --format v1을 추가하세요.",
      "v2 はサービスの方式と判明したコンテキスト長を記録します。旧形式の匿名レポートは単発のコマンドに --format v1 を追加します。")}</p>
    <code className={controls.command} dir="ltr">{'node --import tsx scripts/extraction-probe.ts '+service+' "MODEL_ID" --rounds '+rounds+' --timeout-ms 60000 --budget-ms 300000'+(file?" --run --out "+file:"")}</code>
    {file && <PairCommand kind="receipt" service={service} rounds={rounds}/>}
  </details>;
}

function Report({data}:{data:ExtractionReport}) {
  const t=useInterfaceText();
  const w=useWords();
  const [draft,choose]=useState<ExtractionPolicy>("strict");
  const [confirmed,confirm]=useState<ExtractionPolicy>();
  const [filter,setFilter]=useState("all");
  const view=useMemo(()=>extractionReview(data),[data]);
  const stops={
    cancelled:t("已取消","Cancelled","已取消","취소됨","キャンセル"),
    budget:t("总时限已到","Budget elapsed","總時限已到","전체 제한 시간 초과","全体の時間切れ"),
    timeout:t("请求超时","Request timeout","請求逾時","요청 시간 초과","要求タイムアウト"),
    rejected:t("请求被拒绝","Request rejected","請求遭拒","요청 거부","要求を拒否"),
    transport:t("连接或响应异常","Connection or response error","連線或回應異常","연결 또는 응답 오류","接続・応答エラー"),
    memory:t("内存不足","Out of memory","記憶體不足","메모리 부족","メモリ不足"),
    busy:t("服务繁忙","Service busy","服務忙碌","서비스 사용 중","サービス混雑"),
    identity:t("模型无法确认或已变更","Model unavailable or changed","模型無法確認或變更","모델 확인 불가 또는 변경","モデルを確認できないか変更済み"),
  };
  const partial=t("缺测","Incomplete","缺測","미완료","未完了");
  const options={
    all:t("全部","All","全部","전체","すべて"),
    fail:t("有未通过项","Any failed reply","含未通過項","실패 응답 포함","不合格あり"),
    extra:t("仅因多余字段未通过","Only extra fields","僅因額外欄位未通過","추가 필드만 오류","余分な項目のみ"),
    missing:partial,
  };
  const visible=view.pairs.filter(p=>filter==="all" || (filter==="missing" ? !p.complete : p.rows.some(row=>{
    const v=extractionVerdict(row.grade);
    return filter==="extra" ? v.relaxed && !v.strict : row.grade && confirmed && !v[confirmed];
  })));
  return <div className={controls.sheet+" "+css.comparison} data-extraction-report="">
    <strong>{t("已收到双侧结果","Both replies received","已收到兩側結果","양쪽 응답 수신","両方の応答あり")} · {view.complete} / {view.planned}</strong>
    <p>{w.round} · {data.rounds}　{t("单次 / 总时限","Per call / overall","單次 / 總時限","요청별 / 전체","各回 / 全体")} · {data.timeoutMs} / {data.budgetMs} ms</p>
    {data.stopped && <p role="status">{stops[data.stopped]} · {t("保留计划分母。","Planned denominators retained.","保留原訂分母。","계획한 분모 유지.","計画時の分母を維持。")}</p>}
    <div className={css.cards}>
      {(["prompt","schema"] as const).map(k=><div key={k} data-total={k}>
        <strong>{w[k]}</strong>
        <p>{w.strict} · {view[k].strict} / {view.planned}　{w.relaxed} · {view[k].relaxed} / {view.planned}</p>
        <span>{t("返回 / 唯一键对象 / 重排","Returned / Unique-key objects / Reordered","傳回 / 無重複鍵物件 / 重排","응답 / 고유 키 객체 / 순서 변경","応答 / キー重複なし / 並べ替え")} · {view[k].returned} / {view[k].objects} / {view[k].reordered}</span>
      </div>)}
    </div>
    <p className={css.note}>{t("匿名记录不能确认跨文件的模型身份，也无法证明服务使用了约束。未回传模型名",
      "Anonymous reports cannot verify model identity across runs or prove schema enforcement. Missing model echoes",
      "匿名紀錄無法確認跨檔案模型身分，亦無法證明服務使用約束。未傳回模型名",
      "익명 기록은 실행 간 동일 모델이나 제약 적용을 입증하지 못합니다. 모델명 미반환",
      "匿名記録ではファイル間の同一性や制約の適用を証明できません。モデル名の未返却")} · {view.unconfirmed}</p>
    <div className={pane.box}>
      <label>{t("逐题复核规则","Rule for review","逐題複核規則","문항 검토 규칙","設問の確認規則")}
        <select data-extraction-policy="" value={draft} onChange={e=>{choose(e.target.value as ExtractionPolicy); confirm(undefined);setFilter("all");}}>
          <option value="strict">{w.strict}</option><option value="relaxed">{w.relaxed}</option>
        </select>
      </label>
      <button type="button" data-extraction-confirm="" className="analysis-action" disabled={draft===confirmed}
        onClick={()=>confirm(draft)}>{t("确认复核规则","Confirm review rule","確認複核規則","검토 규칙 확인","確認規則を確定")}</button>
    </div>
    {!confirmed ? <p>{t("确认后查看逐题结果，不会改写文件。","Confirm to inspect replies. The file stays unchanged.",
      "確認後查看逐題結果，檔案不會改寫。","확인 후 문항별 결과를 봅니다. 파일은 유지됩니다.","確定後に個別の結果を表示します。ファイルは変更しません。")}</p> :
      <div data-extraction-review={confirmed}>
        <div className={pane.box}>
          <label>{t("筛选样例","Filter examples","篩選範例","예시 필터","例の絞り込み")}
            <select data-extraction-filter="" value={filter} onChange={e=>setFilter(e.target.value)}>
              {Object.entries(options).map(([k,name])=><option key={k} value={k}>{name}</option>)}
            </select>
          </label>
          <span role="status">{w[confirmed]} · {t("匹配题对","Matching pairs","符合的題對","일치하는 쌍","該当ペア")} {visible.length} / {view.planned}</span>
        </div>
        {visible.map(p=><details className={pane.row} key={p.round+"-"+p.task} data-extraction-pair="">
          <summary>{w.round} {p.round} · {w.task} #{p.task} · {!p.complete ? partial :
            p.rows.filter(r=>extractionVerdict(r.grade)[confirmed]).length+" / 2 "+w.ok}</summary>
          <dl className={css.properties}>{p.rows.map((r,i)=>
            <div key={r.arm}><dt>{i+1}. {w[r.arm]} · {r.ms} ms</dt>
              <dd>{r.grade && <strong>{extractionVerdict(r.grade)[confirmed]?w.ok:w.miss} · </strong>}<FieldResult grade={r.grade}/></dd>
            </div>)}</dl>
          {!p.complete && <p>{partial}</p>}
        </details>)}
      </div>}
  </div>;
}

export function ExtractionProbe() {
  const t=useInterfaceText();
  return <details className={pane.row+" "+css.root+" "+layout.root} data-extraction-probe="">
    <summary>{t("票据抽取 · 五字段核对","Receipt extraction · Five fields","單據擷取 · 五欄核對","영수증 추출 · 필드 5개","伝票の抽出 · 5項目の照合")}</summary>
    <p>Chat Completions · {t("四张虚构票据。交替先发普通提示或 JSON Schema 请求，第二轮反转顺序。",
      "Four fictional receipts. Alternate prompt-only and JSON Schema requests, reversing order in round two.",
      "四張虛構單據。交替先送一般提示或 JSON Schema 請求，第二輪反轉順序。",
      "가상 영수증 4건에 일반 요청과 JSON 스키마 요청 순서를 번갈아 적용하고 2회차에 뒤집습니다.",
      "架空の伝票4件。指示のみと JSON Schema 付きの順を交替し、2周目で逆にします。")}</p>
    <p>{t("必填 #1 金额（主单位，普通小数，最多两位）、#2 货币（USD/CNY）、#3 状态（PAID/DUE）、#4 备注（没有则写 null）。#5 纸质副本可省略，填写时须为正确的布尔值。",
      "Required #1 amount (major unit, plain decimal, up to two places), #2 currency (USD/CNY), #3 status (PAID/DUE), #4 note (null when absent). Optional #5 paper copy must be the right boolean if supplied.",
      "必填 #1 金額（主單位，普通小數，最多兩位）、#2 幣別（USD/CNY）、#3 狀態（PAID/DUE）、#4 備註（沒有則填 null）。#5 紙本可省略，填寫須為正確的布林值。",
      "필수 #1 금액(기본 통화 단위, 일반 소수 둘째 자리까지), #2 통화(USD/CNY), #3 상태(PAID/DUE), #4 메모(없으면 null). #5 종이 사본은 생략 가능하며 넣을 경우 정확한 불리언이 필요합니다.",
      "必須 #1 金額（主要通貨単位、通常の小数で2桁まで）、#2 通貨（USD/CNY）、#3 状態（PAID/DUE）、#4 備考（ない場合は null）。#5 紙の控えは任意で、指定時は正しい真偽値が必要です。")}</p>
    <p>{t("严格规则拒绝多余字段，宽松规则忽略它们。两者都允许重排，拒绝重复键，区分大小写。",
      "Strict rejects extra fields. Relaxed ignores them. Both allow reordered keys, reject duplicates and check case.",
      "嚴格規則拒絕額外欄位，寬鬆規則忽略它們。兩者均允許重排、拒絕重複鍵並區分大小寫。",
      "엄격 규칙은 추가 필드를 거부하고 완화 규칙은 무시합니다. 둘 다 순서 변경 허용, 중복 키 거부, 대소문자 구분입니다.",
      "厳格は余分な項目を拒否し、緩和は無視します。どちらも並べ替えを許し、重複キーを拒否し、大文字と小文字を区別します。")}</p>
    <Trial/>
    <Prepare/>
    <ReceiptWorkspace render={data=><Report data={data}/>}/>
  </details>;
}
