import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ObservationRow, SampleObservation } from "./load-observations";
import css from "./ResponseTrace.module.css";

export function useShapeLabels():Record<SampleObservation["shape"],string> {
  const t=useInterfaceText();
  return {
    none:t("没有可见正文","No visible text","沒有可見正文","본문 없음","本文なし"),
    integer:t("纯整数","Integer","純整數","정수","整数"),
    object:t("单字段整数对象","Single integer field","單欄位整數物件","정수 필드 하나","整数フィールド 1 件"),
    decimal:t("数字写法或精度不合规","Unsupported notation or precision","數字寫法或精度不符","숫자 표기 또는 정밀도 오류","数値表記または精度が不正"),
    fence:t("外层代码块","Code fence","外層程式碼區塊","코드 블록","コードブロック"),
    duplicate:t("顶层键重复","Repeated top-level key","頂層鍵重複","최상위 키 중복","最上位キーが重複"),
    extra:t("有多余字段","Extra fields","有多餘欄位","추가 필드","余分なフィールド"),
    key:t("缺少 total 字段","Missing total field","缺少 total 欄位","total 필드 없음","total がありません"),
    type:t("JSON 类型不符","Wrong JSON type","JSON 類型不符","JSON 형식 오류","JSON 型の不一致"),
    syntax:t("JSON 无法解析","Invalid JSON","無法剖析 JSON","JSON 구문 오류","JSON 構文エラー"),
    other:t("含非整数内容","Not an integer alone","含非整數內容","정수 외 내용 포함","整数以外の内容あり"),
  };
}

export function ResponseTraceDetails({item,label,limit}:{item:ObservationRow;label:string;limit:number}) {
  const t=useInterfaceText();
  const shapes=useShapeLabels();
  const {observed:o,row}=item;
  const ms=(n:number|null)=>n===null?"—":n+" ms";
  const task=item.width ? t("题号","Task","題號","문제","問題")+" "+(row.index%4+1)+" · "+
    t("轮次","Round","輪次","회차","ラウンド")+" "+(Math.floor(row.index/4)+1) : t("预热","Warm-up","預熱","워밍업","ウォームアップ");
  const title=<strong data-observation-result="">{task} · {label}</strong>;
  if (!o) return <div className={css.note}>{title}<p>{t("请求失败，无法核对答复。请查看中断位置和重跑预算。","Request failed. Check the stop point and retry budget.","請求失敗，請檢查中斷位置與重跑預算。","요청 실패. 중단 위치와 재실행 예산을 확인하세요.","要求失敗。停止箇所と再試行の予算を確認してください。")}</p></div>;
  const signal=o.reasoning?t("有","Observed","有","관측","観測あり"):t("未观测到","Not observed","未觀測到","미관측","未観測");
  const mode=o.mode==="thinking"?t("思考","Thinking","思考","추론","推論"):o.mode==="standard"?t("标准","Standard","標準","표준","標準"):"—";
  const source={
    observed:t("客户端观测","Observed by client","用戶端觀測","클라이언트 관측","クライアント観測"),
    buffered:t("缓冲回放","Buffered","緩衝回放","버퍼링","バッファー再生"),
    "non-stream":t("非流式","Non-streaming","非串流","비스트리밍","非ストリーム"),
    upstream:t("上游流式","Upstream stream","上游串流","상위 스트림","上流ストリーム"),
  };
  return <div data-observation-item="">
    {title}
    <dl className={css.properties}>
      {[
        [t("正文形式","Answer form","正文形式","답변 형태","回答形式"),shapes[o.shape]],
        [t("结束原因","Finish reason","結束原因","종료 사유","終了理由"),o.finish],
        [t("输出词元 / 请求上限","Output tokens / requested cap","輸出詞元 / 請求上限","출력 토큰 / 요청 상한","出力トークン / 要求上限"),(row.tokens??"—")+" / "+limit],
        [t("输入 / 缓存词元","Input / cached tokens","輸入 / 快取詞元","입력 / 캐시 토큰","入力 / キャッシュトークン"),(o.prompt??"—")+" / "+(o.cached??"—")],
        [t("思考信号 / 服务回报模式","Reasoning signal / reported mode","思考訊號 / 服務回報模式","추론 신호 / 보고 모드","推論信号 / 報告モード"),signal+" / "+mode],
        [t("模型标识","Model ID","模型識別碼","모델 ID","モデル ID"),o.echoed?t("回显一致","Echo matched","回報一致","일치","応答と一致"):t("未回显","Not echoed","未回報","미반환","応答なし")],
        [t("计时来源","Timing source","計時來源","시간 측정 출처","計時元"),source[o.source]],
        [t("首段到首字","First chunk to visible text","首段至首字","첫 조각부터 본문까지","先頭チャンクから本文まで"),ms(item.beforeVisible)],
        [t("目录检查 / 其余等待","Catalog check / remainder","目錄檢查 / 其餘等待","목록 확인 / 나머지 대기","一覧確認 / 残りの待ち時間"),ms(o.catalogMs)+" / "+ms(item.afterCheck)],
      ].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
    {o.catalogMs!==null && row.ms>0 && <div className={css.track} aria-hidden="true"><span style={{width:(100*o.catalogMs/row.ms)+"%"}}/></div>}
    <p>{t("深色段为请求前的目录检查，其余时间包含传输与生成。横线表示缺测。未看到思考信号不能证明推理已关闭。",
      "The dark segment marks the catalog check. The rest includes transport and generation. Dashes mean unknown. No reasoning signal does not establish that thinking was off.",
      "深色段為目錄檢查，其餘含傳輸與生成。橫線表示缺測。未見思考訊號無法證明推理已關閉。",
      "진한 부분은 목록 확인, 나머지는 전송과 생성 등입니다. 대시는 미관측입니다. 신호가 없어도 추론이 꺼졌다고 단정할 수 없습니다.",
      "濃い部分は一覧確認、残りは転送や生成を含みます。横線は未計測です。信号がなくても推論の停止は確認できません。")}</p>
    {item.noStream && <p className={css.note}>{t("服务未逐段交付，不据此估算首字。","Buffered delivery cannot establish first-visible latency.","服務未逐段傳送，不估算首字。","버퍼링 응답에서는 첫 글자 시간을 추정하지 않습니다.","一括応答から最初の文字までの時間は推定できません。")}</p>}
    {item.limit && <p className={css.note}>{item.noAnswer ?
      t("达到生成上限时还没有正文。先核对思考模式，再单独验证输出预算。","No visible text before the limit. Check reasoning mode, then test a separate output budget.","達到上限時仍無正文，先核對思考模式，再單獨測試輸出預算。","상한까지 본문이 없습니다. 추론 모드 확인 후 별도로 출력 예산을 시험하세요.","上限まで本文なし。推論モードを確認し、出力枠を別途検証してください。") :
      t("有正文，但触及上限。不能用片段判断答案正确。","Text was cut off. A fragment cannot establish correctness.","已有正文但觸及上限，不能以片段判定正確。","본문이 잘려 정답 여부를 판정할 수 없습니다.","本文が途中で切れたため、断片では正解と判定できません。")}</p>}
    {o.unfenced && <p className={css.note} data-fence-check="">{o.unfenced==="correct" ?
      t("只去掉一层代码块就能通过。可复查纯文本约束，原成绩仍为格式不符。","Removing one fence would pass. Review plain-text constraints. The original still fails format.","移除一層程式碼區塊即可通過。請檢查純文字限制，原成績仍為格式不符。","코드 블록 하나를 제거하면 통과합니다. 일반 텍스트 조건을 확인하세요. 원점수는 유지됩니다.","コード枠を一つ外せば通過します。平文の指示を見直してください。元の形式エラーは維持します。") :
      o.unfenced==="value" ? t("去掉代码块后数值仍错误。","The value is still wrong without the fence.","移除程式碼區塊後數值仍錯誤。","코드 블록 제거 후에도 값이 틀립니다.","コード枠を外しても数値が誤っています。") :
      t("去掉代码块后格式仍不合规。","The inner format still fails.","移除程式碼區塊後格式仍不符。","코드 블록 내부도 형식이 틀립니다.","コード枠の中も形式が不正です。")}</p>}
  </div>;
}
