import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { usePersonalJsonText } from "./personal-json-text";
import type { ReplyReview, ToolProblem } from "./reply-inspector";
import type { SourceSpan } from "./personal-json-document";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";
import css from "./PersonalJsonBatch.module.css";

const position=(span:SourceSpan)=>(span.start+1)+"–"+span.end;

export function ReplyResult({result:r,unwrap}:{result:ReplyReview;unwrap:()=>void}) {
  const t=useInterfaceText(),words=usePersonalJsonText();
  const formats={
    empty:t("正文为空","Empty body","正文為空","빈 본문","本文が空"),
    unsupported:t("不支持非文本正文","Non-text body unsupported","不支援非文字正文","텍스트가 아닌 본문은 지원하지 않습니다","非テキスト本文は非対応"),
    json:t("JSON 对象或数组","JSON object or array","JSON 物件或陣列","JSON 객체 또는 배열","JSON オブジェクトまたは配列"),
    fence:t("一段代码围栏","One fenced block","一段程式碼圍欄","코드 블록 1개","コードブロック1件"),
    surrounded:t("含额外文字","Surrounding text","含額外文字","추가 텍스트","前後に余分な文字"),
    multiple:t("存在多段，无法确定唯一结果","Multiple fragments. No single answer.","有多段，無法確定唯一結果","여러 조각이 있어 하나를 선택할 수 없습니다","複数の断片があり一意に決まりません"),
    invalid:t("正文格式有误","Invalid body","正文格式有誤","본문 형식 오류","本文の形式エラー"),
  };
  const finish={
    stop:t("正常结束","Stopped normally","正常結束","정상 종료","正常終了"),
    missing:t("缺少结束原因","No finish reason","缺少結束原因","종료 사유 누락","終了理由なし"),
    other:t("未知结束原因","Unknown finish reason","未知結束原因","알 수 없는 종료 사유","不明な終了理由"),
    content_filter:t("内容过滤","Content filter","內容過濾","콘텐츠 필터","フィルタリング"),
    length:t("达到长度上限","Length limit","達長度上限","길이 한도","長さ上限"),
    tool_calls:t("请求工具调用","Tool calls requested","請求工具呼叫","도구 호출 요청","ツール呼び出し要求"),
  };
  const toolIssue:Record<ToolProblem,string>={
    ...words.issue,
    arguments:t("参数必须是 JSON 字符串","Arguments must be a JSON string","參數須為 JSON 字串","인수는 JSON 문자열이어야 합니다","引数は JSON 文字列が必要です"),
    object:t("参数须解析为对象","Arguments must decode to an object","參數須解析為物件","인수는 객체여야 합니다","引数の最上位はオブジェクトのみ"),
    shape:t("调用格式有误","Invalid function call","呼叫格式有誤","호출 형식 오류","呼び出しの形式エラー"),
    id:t("调用编号缺失或重复","Missing or duplicate call ID","呼叫編號缺漏或重複","호출 ID 누락 또는 중복","呼び出し ID の欠落または重複"),
    name:t("缺少函数名","Missing function name","缺少函式名稱","함수 이름 누락","関数名なし"),
    root:t("参数须解析为对象","Arguments must decode to an object","參數須解析為物件","인수는 객체여야 합니다","引数の最上位はオブジェクトのみ"),
  };
  const area=t("正文位置","Body position","正文位置","본문 위치","本文の位置");
  return <div className={layout.results}>
    <p>{t("候选","Choice","候選","후보","候補")} #{r.index} · {formats[r.format]}</p>
    <div role="status" className={layout.scores}>
      <div>{t("结束原因","Finish reason","結束原因","종료 사유","終了理由")}
        <strong data-reply-finish={r.finish}>{finish[r.finish]}</strong></div>
      <div>{t("原始 JSON 正文","Original JSON body","原始 JSON 正文","원본 JSON 본문","元の JSON 本文")}
        <strong data-reply-strict={r.strict}>{words.verdict[r.strict]}</strong></div>
      <div>{t("工具调用","Tool calls","工具呼叫","도구 호출","ツール呼び出し")}
        <strong data-reply-tools={r.toolVerdict}>{r.toolVerdict==="optional"?
          t("未要求","Not required","未要求","필수 아님","必須ではありません"):words.verdict[r.toolVerdict]}</strong></div>
    </div>
    <div className={layout.status}>
      {r.empty && <p data-reply-empty="">{t("没有可用正文。工具调用另行检查。","No usable body. Calls are checked separately.","沒有可用正文。工具呼叫另行檢查。","사용 가능한 본문이 없습니다. 도구 호출은 따로 검사합니다.","利用できる本文がありません。ツール呼び出しは別途検査します。")}</p>}
      {r.reasoning && <p data-reply-reasoning="">{t("检测到推理通道，未作为答案。","Reasoning detected and excluded from the answer.","偵測到推理通道，未當作答案。","추론 데이터를 감지하여 답변에서 제외했습니다.","推論データを検出し、回答から除外しました。")}</p>}
      {r.filtered && <p data-reply-filtered="">{t("存在过滤或拒答信号。","Filtering or refusal reported.","有過濾或拒答訊號。","필터 또는 거부 신호가 있습니다.","フィルタまたは拒否の信号があります。")}</p>}
      {r.truncated && <p data-reply-truncated="">{t("输入或输出可能被截断。","Input or output may be truncated.","輸入或輸出可能截斷。","입력 또는 출력이 잘렸을 수 있습니다.","入力または出力が途中で切れた可能性があります。")}</p>}
      {r.problem && <p>{words.issue[r.problem]}</p>}
      {r.prefix && <p data-reply-prefix="">{area} · {t("前缀","Prefix","前綴","접두부","先頭")} {position(r.prefix)}</p>}
      {r.suffix && <p data-reply-suffix="">{area} · {t("后缀","Suffix","後綴","접미부","末尾")} {position(r.suffix)}</p>}
      {r.toolConflict && <p data-reply-conflict="">{t("调用列表与结束原因不符，或调用格式不受支持。","The call list conflicts with the finish reason or uses an unsupported format.","呼叫清單與結束原因不符，或格式不受支援。","호출 목록이 종료 사유와 일치하지 않거나 지원하지 않는 형식입니다.","呼び出し一覧と終了理由が矛盾するか、形式が非対応です。")}</p>}
    </div>
    {r.format==="fence" && <div className={pane.flex}>
      <button type="button" className="analysis-action" aria-pressed={!!r.preview} data-reply-unwrap="" onClick={unwrap}>
        {t("试算去掉围栏","Try without fence","試算移除圍欄","코드 울타리 제외 시뮬레이션","囲みを除いて試算")}
      </button>
      {r.preview && <span role="status" data-reply-preview={r.preview}>
        {r.preview==="json"?formats.json:words.issue[r.preview]} · {t("原判不变","Original verdict unchanged","原判不變","원래 판정 유지","元の判定は維持")}
      </span>}
    </div>}
    {r.fields && <div className={layout.review}>
      <strong data-reply-failed={r.fields.failed}>{r.preview?words.trial:words.base} · {t("不符项","Failed checks","不符項","불일치","不一致")} {r.fields.failed} / {r.fields.count}</strong>
      {r.strict!=="pass" && <span>{t("仅核对现有字段，不能确认整条回复可用。","Field diagnostics only. They do not establish a usable reply.","僅核對現有欄位，無法確認整條回覆可用。","필드만 확인하며 전체 응답을 보장하지 않습니다.","項目のみの照合です。回答全体の有効性は保証されません。")}</span>}
      {!!r.fields.differences.length && <div className={css.issues} tabIndex={0} role="region" aria-label={words.views.differences}>
        {r.fields.differences.map(d=><div key={d.number} data-reply-field={d.issue}>
          #{d.number} · {words.field[d.issue]} · {words.verdict[d.blocking?"fail":"pass"]}
        </div>)}
      </div>}
    </div>}
    {!!r.tools.length && <div className={layout.review}>
      <strong>{t("按调用顺序核对参数","Arguments in call order","依呼叫順序核對參數","호출 순서로 인수 검사","呼び出し順に引数を検査")} · {r.tools.length}</strong>
      {r.tools.map(tool=><div key={tool.position} data-reply-call={tool.position}>
        #{tool.position} · {tool.repeat && t("同名 · ","Repeated name · ","同名 · ","같은 이름 · ","同名 · ")}
        {tool.issue?toolIssue[tool.issue]:words.verdict.pass} · {t("文件位置","File position","檔案位置","파일 위치","ファイル位置")} {position(tool.source)}
      </div>)}
      <span>{t("仅检查调用结构和参数 JSON，不验证工具执行或业务规则。","Structure and JSON arguments only. Execution and business rules are unverified.","僅檢查呼叫結構與參數 JSON，不驗證執行或業務規則。","구조와 인수 JSON만 검사합니다. 실행과 업무 규칙은 확인하지 않습니다.","構造と引数の JSON のみを確認します。実行や業務規則は未検証です。")}</span>
    </div>}
    {(r.prefix||r.suffix||r.tools.length>0) && <small>{t(
      "位置从 1 起，按 UTF-16 计，不含文件开头的 BOM。正文位置在解码后计算。",
      "Positions count UTF-16 units from 1, excluding the file BOM. Body offsets refer to decoded text.",
      "位置從 1 起，按 UTF-16 計，不含檔案開頭的 BOM。正文位置在解碼後計算。",
      "위치는 파일 BOM을 빼고 UTF-16 단위로 1부터 셉니다. 본문은 디코딩 후 계산합니다.",
      "位置はファイル先頭の BOM を除き UTF-16 単位で1から数えます。本文位置はデコード後のものです。")}</small>}
  </div>;
}
