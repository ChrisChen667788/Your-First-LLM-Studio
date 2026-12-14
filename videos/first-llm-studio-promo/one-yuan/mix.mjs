#!/usr/bin/env node
// Render the 36-second Mandarin master from seven dry vocal takes and the score.
// Usage: node mix.mjs /path/to/final.wav
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.argv[2]) throw Error("Supply a destination .wav file");
const dest = resolve(process.argv[2]);
const dir = fileURLToPath(new URL(".", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "one-yuan-"));
const score = join(scratch, "one-yuan.wav");
// Start (ms), line gain matching (dB), playback tempo. Each take has its
// natural lead and tail. Only the longer LoRA line needs time compression.
const takes = [
  [260, -2, 1], [4910, .4, 1], [9720, -.4, 1], [14520, .5, 1.1],
  [19410, .4, 1], [26690, 1, 1], [31730, -.3, 1],
];
try {
  execFileSync(process.execPath, [join(dir, "soundtrack.mjs"), score]);
  const graph = takes.map(([start, gain, tempo], i) =>
    `[${i+1}:a]aresample=48000${tempo !== 1 ? ",atempo=" + tempo : ""},` +
    `volume=${gain}dB,adelay=${start}[v${i}]`);
  graph.push(
    takes.map((_, i) => `[v${i}]`).join("") +
      `amix=inputs=${takes.length}:normalize=0,apad=whole_dur=36,` +
      "highpass=f=80,lowpass=f=14300,equalizer=f=2600:width_type=o:width=1.3:g=.9," +
      "acompressor=threshold=.10:ratio=2.4:attack=5:release=115:makeup=1.24:knee=2," +
      "volume=3.8dB,pan=stereo|c0=c0|c1=c0,asplit=2[voice][key]",
    // Carve a gentle space in the score for speech, retaining stereo movement.
    "[0:a]volume=-4.7dB,equalizer=f=2100:width_type=o:width=2:g=-2[bed]",
    "[bed][key]sidechaincompress=threshold=.041:ratio=1.62:attack=12:release=340:knee=4[duck]",
    "[duck][voice]amix=inputs=2:duration=first:normalize=0,volume=.7dB," +
      "alimiter=limit=.766:attack=5:release=92:level=0:latency=1,atrim=end_sample=1728000[mix]",
  );
  execFileSync(process.env.FFMPEG_PATH ?? "ffmpeg", [
    "-nostdin", "-y", "-v", "error", "-i", score,
    ...takes.flatMap((_, i) => ["-i", join(dir, "voice", i + ".flac")]),
    "-filter_complex", graph.join(";"), "-map", "[mix]", "-map_metadata", "-1",
    "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", dest,
  ], { stdio: "inherit" });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
