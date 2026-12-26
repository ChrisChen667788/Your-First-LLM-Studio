"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Load secondary panels on demand. Keep drafts and in-flight tasks when collapsed. */
export function DeferredSection({
  title, anchors = "", children,
}: {
  title: string;
  anchors?: string;
  children: ReactNode;
}) {
  const section = useRef<HTMLDetailsElement>(null);
  const [visited, setVisited] = useState(false);

  useEffect(() => {
    if (!anchors) return;
    const node = section.current;
    if (!node) return;
    const ids = anchors.split(" ");
    let frame = 0;
    const reveal = () => {
      const id = window.location.hash.slice(1);
      if (!id || !ids.includes(id)) return;
      node.open = true;
      // A newly opened section mounts its panels on the native toggle event.
      if (visited) {
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(() => {
          document.getElementById(id)?.scrollIntoView({ block: "start" });
        });
      }
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => {
      window.removeEventListener("hashchange", reveal);
      window.cancelAnimationFrame(frame);
    };
  }, [anchors, visited]);

  return (
    <details
      ref={section}
      onToggle={(event) => { if (event.currentTarget.open) setVisited(true); }}
      className="min-w-0 rounded-xl border border-white/10 bg-slate-950/60"
    >
      <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-medium text-slate-200 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
        {title}
      </summary>
      {visited && <div className="grid min-w-0 grid-cols-1 gap-3 p-2">{children}</div>}
    </details>
  );
}
