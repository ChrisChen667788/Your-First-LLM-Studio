"use client";
import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { cacheShape, modelBudget, type CacheShape } from "./device-memory";
import styles from "./DeviceInsight.module.css";
import css from "./ReplicationAudit.module.css";

export function DeviceMemory(){
  const ui=useInterfaceText();
  const [open,toggle]=useState(false);
  return <details className={"analysis-pane "+styles.pane} data-load="memory" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>{ui("估算模型与上下文内存","Estimate model and context memory","估算模型與上下文記憶體","모델 및 문맥 메모리 추정","モデルとコンテキストのメモリを概算")}</summary>
    {open && <Planner/>}
  </details>;
}

// The preset is an illustration, never inferred from the user's model name.
const example={layers:48,heads:4,width:128,maxTokens:40960};
const initial={capacity:"",reserve:"",file:"",total:"",active:"",bits:"4",context:"4096",parallel:"1",bytes:"2"};
function Planner(){
  const ui=useInterfaceText();
  const {locale}=useDeviceReportText();
  const [v,set]=useState(initial);
  const [fileMode,mode]=useState(true);
  const [shape,shapeOf]=useState<CacheShape>();
  const [preset,setPreset]=useState(false);
  const [phase,stage]=useState<"example"|"read"|"error"|"idle"|"ready">("idle");
  const token=useRef(0);
  function change(next:typeof v){set(next);if(phase==="example") stage("ready");}
  function clear(demo:boolean){
    token.current++;
    set(demo?{...initial,capacity:"32",reserve:"8",total:"30.5",active:"3.3"}:initial);
    setPreset(demo);mode(!demo); shapeOf(demo?example:undefined); stage(demo?"example":"idle");
  }
  async function load(file:File){
    const id=++token.current;
    setPreset(false);shapeOf(undefined);stage("read");
    try {
      const parsed=file.size<=128*1024 && cacheShape(await file.text());
      if(id!==token.current)return;
      if(!parsed)throw Error();
      shapeOf(parsed);stage("ready");
    } catch {if(id===token.current)stage("error");}
  }
  const number=(s:string)=>/^\d+(?:[.,]\d+)?$/.test(s.trim())?Number(s.trim().replace(",",".")):NaN;
  const val=(key:keyof typeof v,title:string,opts?:number[])=>
    <label>{title}{opts?<select data-mem={key} value={v[key]} onChange={e=>change({...v,[key]:e.target.value})}>
      {opts.map(n=><option key={n}>{n}</option>)}
    </select>:<input type="text" data-mem={key} autoComplete="off" inputMode="decimal" maxLength={14} value={v[key]}
      onChange={e=>change({...v,[key]:e.target.value})}/>}</label>;
  const estimate=modelBudget({
    capacity:number(v.capacity),reserve:number(v.reserve),context:shape?number(v.context):1,parallel:shape?number(v.parallel):1,
    cacheBytes:Number(v.bytes) as 1|2|4,shape,
    weights:fileMode?{gib:number(v.file)}:{totalB:number(v.total),activeB:v.active?number(v.active):undefined,bits:number(v.bits)}
  });
  const format=(n:number|null)=>n===null?"—":n.toLocaleString(locale,{maximumFractionDigits:3})+" GiB";
  const messages={
    weights:ui("权重已用尽预算。先减小模型或更换量化。","Weights exhaust the budget. Try a smaller model or different quantization.","權重已用盡預算。請先縮小模型或更換量化。","가중치가 예산을 초과합니다. 작은 모델이나 다른 양자화를 선택하세요.","重みだけで予算に達します。小さいモデルか別の量子化を選んでください。"),
    context:ui("超过配置文件的上下文长度。","Context exceeds the configuration limit.","超過設定檔的上下文長度。","설정의 문맥 길이를 초과합니다.","設定のコンテキスト長を超えています。"),
    cache:ui("缓存已用尽余量。先降至单请求，再缩短上下文。","No room left with cache. Try one request, then reduce context.","快取已用盡餘量。先降為單一請求，再縮短上下文。","캐시 공간 부족. 동시 요청을 1로 줄인 후 문맥을 줄이세요.","キャッシュの余裕がありません。まず単一要求にし、次に文脈を短くしてください。"),
    missing:ui("缺少可用的注意力配置，只估算权重。","Weights only. Attention settings unavailable.","缺少可用的注意力設定，僅估算權重。","어텐션 설정이 없어 가중치만 추정합니다.","アテンション設定がないため重みのみ概算します。"),
    estimate:ui("仍有理论余量。先实测一次单请求并观察内存压力。","Estimated headroom only. Check memory pressure during one request first.","尚有理論餘量。先試單一請求並觀察記憶體壓力。","이론상 여유가 있습니다. 먼저 단일 요청으로 메모리 부담을 확인하세요.","概算上の余裕です。最初に単一要求でメモリ負荷を確認してください。"),
  };
  return <div className={css.stack}>
    <p>{ui("仅本页估算，不加载模型。只填一块可用内存池，独显填显存。预留系统与推理开销，关闭即清除。",
      "Local estimate only. No model is loaded. Use one memory pool, VRAM for a discrete GPU. Reserve OS and runtime overhead. Closing clears the form.",
      "只在本頁估算，不載入模型。請填單一記憶體池，獨顯填顯示記憶體。保留系統和推論開銷，關閉即清除。",
      "모델을 로드하지 않습니다. 메모리 풀 하나만 입력하세요. 외장 GPU는 VRAM을 쓰세요. OS와 실행 공간을 남겨 두세요. 닫으면 지워집니다.",
      "モデルは読み込みません。単一のメモリ領域を指定し、単体 GPU は VRAM を使います。OS と実行用に余裕を残してください。閉じると消去されます。")}</p>
    <div className={styles.flex}>
      <button type="button" className="analysis-action" onClick={()=>clear(true)}>
        {ui("填入示例","Use example","填入範例","예시 입력","例を入力")} · Qwen3 30B A3B</button>
      <button type="button" className="analysis-action" onClick={()=>clear(false)}>{ui("清空","Clear","清空","지우기","クリア")}</button>
    </div>
    {phase==="example"&&<p>{ui("示例采用 4 位名义权重和 32 GiB 假设设备。","Example uses nominal 4-bit weights and an assumed 32 GiB device.","範例採用 4 位元名義權重和假設的 32 GiB 裝置。","4비트 가중치, 32 GiB 기기를 가정한 예시입니다.","4ビットの重みと32 GiB端末を仮定した例です。")}</p>}
    <div className={styles.box+" "+css.weightFields}>
      {val("capacity",ui("容量","Capacity","容量","용량","容量")+" · GiB")}
      {val("reserve",ui("预留","Reserve","預留","예비","予約")+" · GiB")}
      <label>{ui("权重依据","Weight basis","權重依據","가중치 기준","重みの基準")}
        <select data-mem="mode" value={fileMode?"file":"total"} onChange={e=>{mode(e.target.value==="file");change(v);}}>
          <option value="file">{ui("权重文件合计","Weight files combined","權重檔合計","가중치 파일 합계","重みファイル合計")}</option>
          <option value="total">{ui("总参数估算","Total parameters","總參數估算","총 매개변수","総パラメータ")}</option>
        </select>
      </label>
      {fileMode?val("file",ui("文件大小","File size","檔案大小","파일 크기","ファイルサイズ")+" · GiB"):<>
        {val("total",ui("总参数","Total","總參數","전체","総数")+" · B")}
        {val("active",ui("激活参数（可选）","Active (optional)","啟用參數（選填）","활성 (선택)","有効数（任意）")+" · B")}
        {val("bits",ui("权重位宽","Bits per weight","權重位元","가중치 비트","重みビット数"),[2,3,4,5,6,8,16,32])}
      </>}
    </div>
    {!fileMode&&<p>{ui("B 为十亿参数。MoE 按总权重估算，不能按激活参数计算驻留量。量化元数据和混合精度另计。",
      "B means billion parameters. Use total MoE weights, even when only some are active. Quantization metadata and mixed precision are extra.",
      "B 為十億參數。MoE 按總權重估算，不能只算啟用參數。量化中繼資料和混合精度另計。",
      "B는 10억입니다. MoE는 활성 수가 아닌 전체 가중치를 사용합니다. 양자화 메타데이터와 혼합 정밀도는 별도입니다.",
      "B は10億です。MoE は有効数にかかわらず全重みで概算します。量子化情報と混合精度は別です。")}</p>}
    <div className={styles.flex}>
      <label className="device-import">{ui("读取配置","Read config","讀取設定","설정 읽기","設定を読み込む")} · config.json
        <input className="sr-only" type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void load(f);}}/>
      </label>
      {shape&&<span>{preset && "Qwen3 30B A3B · "}{shape.layers} {ui("层","layers","層","계층","層")} · {shape.heads} KV × {shape.width} · {shape.maxTokens} tokens</span>}
      {shape&&<button type="button" className="analysis-action" onClick={()=>{shapeOf(undefined);stage("idle");}}>
        {ui("移除配置","Remove config","移除設定","설정 삭제","設定を削除")}</button>}
    </div>
    {phase==="error"&&<p role="alert">{ui("无法读取或不支持此结构。只支持 128 KiB 以内的常规全注意力配置。","Unreadable or unsupported. Use a full-attention config up to 128 KiB.","無法讀取或結構不支援。僅支援 128 KiB 以內的完整注意力設定。","128 KiB 이하의 전체 어텐션 설정만 지원합니다.","128 KiB 以下の通常の全注意設定のみ対応します。")}</p>}
    {shape&&<div className={styles.box}>
      {val("context",ui("每路上下文","Context per sequence","每路上下文","요청당 문맥","系列ごとの長さ")+" · tokens")}
      {val("parallel",ui("并发数","Concurrency","並行數","동시 요청","同時実行数"),[1,2,4,8,16,32,64,128])}
      {val("bytes","KV · "+ui("每元素字节","bytes per element","每元素位元組","요소당 바이트","要素あたりバイト"),[1,2,4])}
    </div>}
    <p role="status" data-budget={estimate?.state??"invalid"}>{estimate?messages[estimate.state]:
      ui("请填写正数，预留须小于容量，激活参数不能超过总参数。","Enter positive numbers. Reserve must be below capacity and active parameters within total.",
      "請填寫正數，預留須小於容量，啟用參數不能超過總數。","양수를 입력하세요. 예비 용량은 전체보다 작고 활성 수는 총수 이하여야 합니다.","正の数を入力してください。予約は容量未満、有効数は総数以下です。")}</p>
    {estimate&&<>
      <dl className={css.metrics}>
        <div><dt>{ui("权重","Weights","權重","가중치","重み")}</dt><dd>{format(estimate.weightGiB)}</dd></div>
        {shape&&<>
          <div><dt>KV × 1</dt><dd>{format(estimate.single)}</dd></div>
          <div><dt>KV × {v.parallel}</dt><dd>{format(estimate.cacheGiB)}</dd></div>
          <div><dt>{ui("余量","Headroom","餘量","잔여","残り")}</dt><dd>{format(estimate.remainder)}</dd></div>
          <div><dt>{ui("理论每路上限","Theoretical per sequence","理論每路上限","요청당 이론 한도","系列ごとの理論上限")}</dt><dd>{estimate.limit} tokens</dd></div>
        </>}
      </dl>
      {shape&&<details className={styles.pane}><summary>{ui("并发变化对余量的影响","Headroom by concurrency","並行數對餘量的影響","동시 요청별 잔여","同時実行数と余裕")}</summary>
        {estimate.sensitivity.map(r=><p key={r.width}>× {r.width} · KV {format(r.cache)} · {ui("余量","Free","餘量","잔여","残り")} {format(r.remaining)}</p>)}
        <p>{ui("按完整上下文预留。未计缓存共享、分层卸载和分页策略，实际占用以运行时为准。","Assumes full contexts. Sharing, offload and paging vary by runtime. Verify actual use.","按完整上下文預留。未計快取共享、分層卸載或分頁，以實測為準。","전체 문맥 기준입니다. 공유, 오프로딩, 페이징은 실제 사용량을 확인하세요.","文脈全体を仮定。共有、オフロード、ページングは実測してください。")}</p>
      </details>}
    </>}
  </div>;
}
