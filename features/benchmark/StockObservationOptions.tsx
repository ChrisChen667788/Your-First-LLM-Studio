"use client";

import {useId,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides,stockPreviewCommand,type StockOptions} from "./inventory";
import css from "./InventorySetup.module.css";

export function withoutObservations(flags:string){
  return flags.replace(/ --(?:observe|explain|after-warmup|expect-context-[ab] \d+)/g,"");
}
export function validContextFlags(flags:string){
  return !/ --expect-context-[ab] 0\b/.test(flags);
}
const valid=(input:string)=>!input||(/^[1-9]\d{0,9}$/.test(input)&&Number(input)<=1e9);

export function StockObservationOptions({flags,change,services}:{
  flags:string;change:(v:string)=>void;services:StockOptions;
}){
  const t=useInterfaceText(),hint=useId();
  const enabled=flags.includes(" --observe"),warm=flags.includes(" --after-warmup");
  const explain=flags.includes(" --explain");
  const [values,set]=useState({A:"",B:""});
  const ready=validContextFlags(flags)&&Number.isInteger(services.budgetMs)&&services.budgetMs>=1000&&services.budgetMs<=1800000;
  return <>
    <label className={css.confirm}>
      <input type="checkbox" data-observe="" checked={enabled} onChange={e=>{
        set({A:"",B:""});change(e.target.checked?flags+" --observe":withoutObservations(flags));
      }}/>
      {t("另存窗口、请求耗时和缓存记录","Save context, request timing and cache observations",
        "另存視窗、請求耗時與快取紀錄","컨텍스트, 요청 시간 및 캐시 기록 별도 저장","コンテキスト・リクエスト時間・キャッシュ記録を別途保存")}
    </label>
    {enabled&&<div className={css.options}>
      <p id={hint}>{t("手动填写期望的词元数，范围 1 至 10 亿。可以留空。不会修改加载设置。",
        "Enter an optional target of 1 to 1,000,000,000 tokens. This does not change load settings.",
        "手動填寫期望的詞元數，範圍 1 至 10 億。可留空，不會變更載入設定。",
        "목표 토큰 수를 1~10억 사이로 입력하거나 비워 두세요. 로드 설정은 바뀌지 않습니다.",
        "目標トークン数を 1～10 億で入力します（任意）。ロード設定は変更されません。")}</p>
      <div className={css.attachments}>{sides.map(k=><label key={k}>
        {k} · {t("期望窗口","Target window","期望視窗","목표 창","目標コンテキスト長")}
        <input type="text" inputMode="numeric" autoComplete="off" dir="ltr" className={css.contextInput}
          data-expected-context={k} aria-invalid={!valid(values[k])} aria-describedby={hint}
          value={values[k]} onChange={e=>{
            const next={...values,[k]:e.target.value};
            set(next);
            // Keep incomplete edits out of shell text and revoke both command confirmations.
            const options=sides.map(side=>next[side]?" --expect-context-"+side.toLowerCase()+" "+
              (valid(next[side])?String(Number(next[side])):"0"):"").join("");
            change(withoutObservations(flags)+" --observe"+(explain?" --explain":"")+options+(warm?" --after-warmup":""));
          }}/>
      </label>)}</div>
      {!validContextFlags(flags)&&<p role="alert">{t("请输入正整数，去掉空格和开头的零，或留空。","Use whole numbers in range without spaces or leading zeros, or leave blank.",
        "請輸入範圍內的正整數，不含空格和開頭的零，或留空。","공백과 앞자리 0 없이 범위 내 정수를 입력하거나 비워 두세요.","空白や先頭のゼロを除いた範囲内の整数を入力するか、空欄にしてください。")}</p>}
      <label className={css.confirm}>
        <input type="checkbox" data-stock-explain="" checked={explain}
          onChange={e=>change(e.target.checked?flags+" --explain":flags.replace(" --explain",""))}/>
        {t("记录正文状态、JSON 错误类别和结束标记。错误正文不保存。",
          "Record body status, JSON error category and finish reason. Malformed text is omitted.",
          "記錄正文狀態、JSON 錯誤類別和結束標記。不保存格式錯誤的正文。",
          "본문 상태, JSON 오류 유형과 종료 사유를 기록합니다. 형식 오류가 있는 본문은 저장하지 않습니다.",
          "本文の状態、JSON エラーの分類、終了理由を記録します。形式不正の本文は保存しません。")}
      </label>
      <label className={css.confirm}>
        <input type="checkbox" data-after-warmup="" checked={warm}
          onChange={e=>change(e.target.checked?flags+" --after-warmup":flags.replace(" --after-warmup",""))}/>
        {t("已手动预热，单列本轮耗时","I ran a warm-up. Label this run separately.",
          "已手動預熱，分列本輪耗時","직접 예열했습니다. 이번 시간을 따로 표시합니다.","手動でウォームアップ済み。今回の時間を別に表示")}
      </label>
      <p>{t("运行前可先查询两侧窗口。替换模型和实例占位符后手动执行，仅查询本机服务，不生成答案。正式运行会再次核验。",
        "To check both windows, replace model and instance placeholders and run this local query. It generates no answers. The actual run checks again.",
        "可先查詢兩側視窗。替換模型與執行個體代號後手動執行，僅查詢本機服務，不產生答案。正式執行會再次核對。",
        "모델과 인스턴스 자리표시자를 바꾸고 로컬 조회를 실행하세요. 답변을 생성하지 않습니다. 실행 시 다시 확인합니다.",
        "モデルとインスタンスの記入例を置き換えて両側を確認できます。ローカル照会のみで回答は生成しません。本番時に再確認します。")}</p>
      {ready&&<code data-context-command="" dir="ltr">{stockPreviewCommand(services)}{flags.replace(" --after-warmup","").replace(" --explain","")} --check-context</code>}
    </div>}
  </>;
}
