import type { AgentFineTuneJob } from "@/lib/agent/types";

type FineTuneJobPathsCardProps = {
  job: AgentFineTuneJob;
  text: Record<string, string>;
};

export function FineTuneJobPathsCard({ job, text }: FineTuneJobPathsCardProps) {
  return (
    <details className="loss-path">
      <summary>{text.bundlePath} · {text.outputDir}</summary>
      <p>
        {text.bundlePath}: {job.bundlePath}
      </p>
      <p>
        {text.outputDir}: {job.outputDir}
      </p>
      <p>
        {text.configFile}: {job.configFile || "--"}
      </p>
    </details>
  );
}
