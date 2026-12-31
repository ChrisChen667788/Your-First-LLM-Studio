"use client";

import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {scopeChange,type StockCheck} from "./stock-scope";

export function StockScopeNotice({result}:{result:StockCheck}){
  const t=useInterfaceText();
  const {full,template,changed}=scopeChange(result);
  if(!full)return null;
  return <div data-scope-change={changed.join("")}>
    {template&&<p data-scope-template="">{t("模板改变了模型输入，需重跑整组。","The template changed the input. Rerun the whole set.","範本改變了模型輸入，需重跑整組。","템플릿 변경으로 입력이 달라졌습니다. 전체 문항을 다시 실행하세요.","テンプレートの変更で入力が変わりました。全問を再実行してください。")}</p>}
    <p><strong>{t("有变化的一侧","Changed sides","有變更的一方","변경된 쪽","変更された側")} · {changed.join(" + ")}</strong>　{t(
      "请重新对照 A 和 B 的全部题目，另存一份初测。","Run all tasks on both A and B. Save a new initial report.",
      "請重新對照 A 和 B 的全部題目，另存初測。","A와 B 모두 전체 문항을 다시 실행하고 새 초기 보고서로 저장하세요.",
      "A と B の全問をやり直し、新しい初回レポートとして保存してください。")}</p>
  </div>;
}
