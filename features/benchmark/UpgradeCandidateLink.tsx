"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AgentTarget } from "@/lib/agent/types";
import { candidateHint, resolveCandidate, upgradeHref, type UpgradeEntry } from "./upgrade-entry";

export function UpgradeCandidateLink({ target, from }: {
  target: AgentTarget;
  from: UpgradeEntry["from"];
  english: boolean;
}) {
  const ui = useInterfaceText();
  const [hint, setHint] = useState<{ target: AgentTarget; pick?: string }>();
  useEffect(() => {
    let current = true;
    candidateHint(target).then(pick => { if (current) setHint({ target, pick }); });
    return () => { current = false; };
  }, [target]);
  if (target.execution !== "local" || hint?.target !== target) return null;
  const label = ui("用作续测候选", "Compare with saved tasks", "用作續測候選", "후보로 다시 평가", "再評価の候補にする");
  return <Link prefetch={false} href={upgradeHref({ from, pick: hint.pick })}
    aria-label={label + " · " + target.label}
    className="inline-block py-1 text-sm text-cyan-200 hover:underline">
    {label}
  </Link>;
}

export function useEntryCandidate(targets: AgentTarget[], pick?: string) {
  const [result, setResult] = useState<{ targets: AgentTarget[]; pick: string; candidate?: AgentTarget }>();
  useEffect(() => {
    if (!pick) return;
    let current = true;
    resolveCandidate(targets, pick).then(candidate => {
      if (current) setResult({ targets, pick, candidate });
    });
    return () => { current = false; };
  }, [pick, targets]);
  if (!pick) return null;
  return result?.targets === targets && result.pick === pick ? result.candidate ?? null : undefined;
}
