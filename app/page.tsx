"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";

type Recent = { id: string; label: string; createdAt: string };
const actions = [
  ["/benchmarks/upgrade", "换模评测", "Evaluate an upgrade", "用同一组任务比较模型、量化或 LoRA，逐题核对答案。", "Check both answers to each task before switching models, quantization or LoRA."],
  ["/compare", "并排对比", "Compare answers", "输入一个问题，同时查看不同配置的回答。", "Send one prompt and read the responses side by side."],
  ["/benchmarks/device-check", "设备与并发测试", "Test local load", "核对首字等待、超时次数和按时答对率。", "Measure first visible text, timeouts and correct answers within your deadline."],
];
export default function Home() {
  const {locale} = useLocale();
  const en = locale === "en";
  const [recent, setRecent] = useState<Recent[] | "failed" | null>(null);
  useEffect(()=>{
    const signal = new AbortController();
    fetch("/api/benchmarks/upgrade",{cache:"no-store",signal:signal.signal})
      .then(async res=>{
        if (!res.ok) throw Error();
        const { sessions } = await res.json();
        if (!Array.isArray(sessions)) throw Error();
        if (!signal.signal.aborted) setRecent(sessions.slice(0,5));
      }).catch(()=>{ if (!signal.signal.aborted) setRecent("failed"); });
    return ()=>signal.abort();
  },[]);
  return <main className="studio-start">
    <header>
      <h1>{en ? "Workspace" : "工作台"}</h1>
      <Link className="studio-primary" href="/models">{en ? "Manage models" : "管理模型"}</Link>
    </header>
    <div className="start-actions">
      {actions.map(([href,zh,title,note,body],i)=><Link key={href} href={href} prefetch={false}>
        <svg width="26" height="26" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={["M4 3h16v18H4z M8 8h8 M8 12h4 M8 16h3 M14 16l2 2 5-6","M2 5h8v14H2z M14 5h8v14h-8z M5 9h2 M17 9h2 M5 13h1 M17 13h2","M2 12h5l3-9 4 18 3-9h5"][i]}/>
        </svg>
        <h2>{en ? title : zh}<span aria-hidden="true">→</span></h2>
        <p>{en ? body : note}</p>
      </Link>)}
    </div>
    <section className="start-recent">
      <header><h2>{en ? "Recent evaluations" : "最近的换模评测"}</h2>
        <Link href="/benchmarks/upgrade/portable">{en ? "Restore archive" : "恢复归档"}</Link>
      </header>
      {recent === null ? <p role="status">{en ? "Loading…" : "正在读取记录…"}</p> :
        recent === "failed" ? <p role="alert">{en ? "Could not load evaluations. " : "无法读取评测记录。"}<Link href="/benchmarks/upgrade">{en ? "Open evaluations" : "打开换模评测重试"}</Link></p> :
        recent.length ? <ul>{recent.map(s=><li key={s.id}><Link href={"/benchmarks/upgrade?id="+encodeURIComponent(s.id)}>
          <span>{s.label}</span><time dateTime={s.createdAt}>{new Date(s.createdAt).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"})}</time>
        </Link></li>)}</ul> :
        <p>{en ? "No evaluations yet. " : "还没有评测记录。"}<Link href="/benchmarks/upgrade?example=1">{en ? "View an offline example" : "查看群聊改期示例"}</Link></p>}
    </section>
    <footer>
      <Link href="/agent">{en ? "New chat" : "开始对话"}</Link>
      <Link href="/benchmarks">{en ? "Benchmarks" : "模型评测"}</Link>
      <Link href="/admin">{en ? "Monitoring" : "监控与设置"}</Link>
      <a href="https://github.com/ChrisChen667788/Your-First-LLM-Studio" rel="noreferrer" target="_blank">GitHub ↗</a>
    </footer>
  </main>;
}
