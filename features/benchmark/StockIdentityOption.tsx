"use client";

import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides,stockPreviewCommand,stockTasks,type StockOptions} from "./inventory";
import {inventoryRequests} from "./inventory-requests";
import {StockObservationOptions,withoutObservations} from "./StockObservationOptions";
import css from "./InventorySetup.module.css";

export function StockIdentityOption({value,change,retry=false,services,flags,changeFlags,taskCount=stockTasks.length}:{
  value:boolean;change:(next:boolean)=>void;retry?:boolean;
  services:StockOptions;flags:string;changeFlags:(next:string)=>void;taskCount?:number;
}){
  const t=useInterfaceText();
  const extended=flags.includes(" --identity-v2");
  const pick=(flag:string,on:boolean)=>changeFlags(on?flags+flag:flags.replace(flag,""));
  const hasStudio=sides.some(k=>services[k]==="lm-studio");
  const plan=inventoryRequests(services,taskCount,true,true);
  const warm=inventoryRequests(services,1,true,true);
  return <>
    <label className={css.confirm}>
      <input type="checkbox" data-stock-identity-opt={retry?undefined:""} data-retry-identity-opt={retry?"":undefined}
        checked={value} onChange={e=>change(e.currentTarget.checked)}/>
      {t("另存模型配置，供初测和补测核对","Save model details separately for both runs",
        "另存模型設定，供初測與補測核對","초기 검사와 재검사를 비교할 모델 설정 별도 저장","初回と再試行の照合用にモデル設定を別途保存")}
    </label>
    {value&&<p>{t(
      "两次都要勾选。附档含服务名、上下文长度、报告指纹、模型与量化等指纹，以及可用的制品摘要。仅留在本机，可关联到特定模型，请勿公开。",
      "Select this for both runs. The file contains services, context sizes, report and model fingerprints, quantization and variant fingerprints, and available artifact digests. Keep it private. These can identify a model.",
      "兩次都需勾選。附檔含服務名稱、上下文長度、報告、模型、量化與變體指紋及可用的製品摘要。可能識別模型，請勿公開。",
      "두 번 모두 선택하세요. 서비스, 컨텍스트 길이, 보고서·모델·양자화·변형 지문과 확인 가능한 파일 해시가 저장됩니다. 모델을 식별할 수 있으니 공유하지 마세요.",
      "両方の実行で選択します。サービス名、コンテキスト長、レポート・モデル・量子化・バリアントの指紋と取得可能なファイルのダイジェストを含みます。モデルが特定されるため非公開で保管してください。"
    )} <bdi dir="ltr">*-identity.json</bdi></p>}
    {value&&<div className={css.options}>
      <label className={css.confirm}>
        <input type="checkbox" data-identity-extended="" checked={extended}
          onChange={e=>changeFlags(e.target.checked?" --identity-v2":"")}/>
        {t("记录实例、服务版本和生成参数","Include instances, server versions and generation settings","記錄執行個體、服務版本和生成參數","인스턴스, 서버 버전, 생성 설정 기록","インスタンス、サーバーバージョン、生成設定も記録")}
      </label>
      {extended&&<>
        <p>{t("中断时另存诊断文件，和原报告一起保留。","Keep the interruption file with the original report if the run stops.",
          "中斷時另存診斷檔，請與原報告一同保留。","중단 시 진단 파일을 원본 보고서와 함께 보관하세요.","中断時の診断ファイルは元のレポートと一緒に保管してください。")} <bdi dir="ltr">*-failure.json</bdi></p>
        {taskCount>0&&<p data-generation-count={plan.generations} data-extra-count={plan.extraMax}>
          {t("生成请求","Generations","生成請求","생성 요청","生成リクエスト")} <strong>{plan.generations}</strong>
          {" · "}{t("另查目录、驻留和版本，最多","Catalog, residency and version checks, up to","另查目錄、駐留和版本，最多",
            "목록, 상주 상태 및 버전 조회 최대","一覧・常駐状況・バージョンの照会は最大")} <strong>{plan.extraMax}</strong>
        </p>}
        <StockObservationOptions flags={flags} change={changeFlags} services={services}/>
        {!retry&&<details className={css.cross} data-warmup="">
          <summary>{t("单独预热（可选）","Separate warm-up (optional)","單獨預熱（選用）","별도 예열(선택 사항)","個別ウォームアップ（任意）")}</summary>
          <p>{t("手动运行后，每侧生成一次，使用题外样例。不计分、不保存。预热可能影响后续耗时。",
            "Run manually for one synthetic prompt per side. Nothing is saved or scored. Later timings may change.",
            "手動執行後，每側以題外範例生成一次。不計分、不儲存。預熱可能影響後續耗時。",
            "직접 실행하면 양쪽에서 별도 예시를 한 번씩 생성합니다. 저장하거나 채점하지 않습니다. 이후 소요 시간이 달라질 수 있습니다.",
            "手動実行で各側に別の例題を 1 回送信。保存・採点は行いません。その後の所要時間に影響する場合があります。")}</p>
          <p>{t("生成请求","Generations","生成請求","생성 요청","生成リクエスト")} <strong>{warm.generations}</strong>
            {" · "}{t("额外查询上限","Additional checks, at most","額外查詢上限","추가 조회 상한","追加照会の上限")} <strong>{warm.extraMax}</strong></p>
          <code dir="ltr" data-warmup-command="">{stockPreviewCommand(services)}{withoutObservations(flags)} --warmup-only</code>
        </details>}
        <p>{t("附档还会保存响应标识、修订、系统指令和停止序列的指纹，以及温度、Top P、输出上限和可用的服务版本。缺失项需手动核对。",
          "Also saves fingerprints for response IDs, revisions, system prompts and stop sequences, plus temperature, Top P, output cap and available versions. Check missing details manually.",
          "附檔另存回應識別碼、修訂、系統指令與停止序列的指紋，以及溫度、Top P、輸出上限與服務版本。缺漏項目請手動確認。",
          "응답 ID, 리비전, 시스템 지시문과 중지 문자열의 지문 및 온도, Top P, 출력 한도와 서버 버전을 저장합니다. 누락된 정보는 직접 확인하세요.",
          "応答 ID、リビジョン、システム指示、停止文字列の指紋と温度、Top P、出力上限、取得可能なバージョンを保存します。不明な項目は手動で確認してください。")}</p>
        {hasStudio&&<>
          <p>{t("将模型占位符替换为本机目录中的键。下方命令仅查看实例。同名实例有多个时，请明确指定可用的实例 ID。旧服务没有实例信息时请手动核实。",
            "Replace each model placeholder with its catalog key. This command only lists instances. For multiple matches, select a routable instance ID. Verify older servers manually.",
            "請以本機模型鍵替換佔位符。下方命令僅列出執行個體。有多個同名項目時請指定可用 ID。舊服務請手動確認。",
            "모델 자리에 로컬 모델 키를 넣으세요. 이 명령은 인스턴스만 조회합니다. 여러 개라면 사용 가능한 ID를 지정하세요. 이전 서버는 직접 확인하세요.",
            "モデルの欄をローカルのキーに置き換えます。次のコマンドは一覧の取得のみです。複数ある場合は利用可能な ID を指定してください。旧サーバーは手動で確認します。")}</p>
          <code data-instance-list="" dir="ltr">node --import tsx scripts/compare-inventory.ts {services.A} &quot;MODEL_A&quot; {services.B} &quot;MODEL_B&quot; --list-instances</code>
        </>}
        {sides.map(side=>{
          if(services[side]==="ollama")return null;
          const studio=services[side]==="lm-studio";
          const flag=" --"+(studio?"instance":"alias")+"-"+side.toLowerCase()+' "'+(studio?"INSTANCE_":"ALIAS_")+side+'"';
          return <label key={side} className={css.confirm}>
            <input data-stock-selector={side} type="checkbox" checked={flags.includes(flag)} onChange={e=>pick(flag,e.target.checked)}/>
            {side} · {studio?t("指定实例 ID","Set instance ID","指定執行個體 ID","인스턴스 ID 지정","インスタンス ID を指定"):
              t("指定已知响应别名","Set known response alias","指定已知回應別名","확인된 응답 별칭 지정","既知の応答別名を指定")}
          </label>;
        })}
        {flags.includes('"')&&<p>{t("执行前将 INSTANCE 或 ALIAS 占位符替换为已核对的值。","Replace INSTANCE or ALIAS placeholders with verified values before running.","執行前請以核對過的值替換 INSTANCE 或 ALIAS。","실행 전 INSTANCE 또는 ALIAS를 확인한 값으로 바꾸세요.","実行前に INSTANCE または ALIAS を確認済みの値に置き換えてください。")}</p>}
      </>}
    </div>}
  </>;
}
