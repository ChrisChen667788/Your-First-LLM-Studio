#!/usr/bin/env node
// node scripts/render-modelscope-docs.mjs --out <empty-dir> [--include CHANGELOG.md]
// stdout is a manifest of repository paths for the ModelScope master overlay.
import {
  existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const root = path.resolve(import.meta.dirname, "..");
const hub = "https://www.modelscope.cn/models/haozi667788/First-LLM-Studio";
const source = "https://github.com/ChrisChen667788/Your-First-LLM-Studio";
const githubFile = /^https:\/\/(?:raw\.githubusercontent\.com\/ChrisChen667788\/Your-First-LLM-Studio|github\.com\/ChrisChen667788\/Your-First-LLM-Studio\/(?:blob|tree|raw))\/(?:refs\/heads\/)?(?:main|master)\//i;
const card = "modelscope/README.md";
const defaults = ["README.md", card, "README.zh-CN.md", "docs/local-evaluation-2026-12-26.md"];

function validate(file) {
  if (/[\\\r\n]/.test(file) || file.startsWith("/") || file.split("/").some(part => part === ".." || part === ".git")) {
    throw new Error(`Invalid repository path: ${file}`);
  }
  const absolute = path.join(root, file);
  if (!existsSync(absolute) || !realpathSync(absolute).startsWith(root + path.sep)) {
    throw new Error(`Missing or external repository path: ${file}`);
  }
  return absolute;
}

function destination(value, from) {
  if (!value || /^(?:#|\?|\/\/)/.test(value)) return value;
  // Keep GitHub releases, issues, comparative references and pinned revisions intact.
  const ownFile = githubFile.test(value);
  if (!ownFile && /^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  const [, rawPath, tail] = /^([^?#]*)(.*)$/.exec(value.replace(githubFile, ""));
  const relative = decodeURIComponent(rawPath.replace(/\\([()])/g, "$1")).replace(/^\//, "");
  const base = ownFile || rawPath.startsWith("/") ? "" : path.posix.dirname(from);
  let file = path.posix.join(base, relative).replace(/\/$/, "");
  if (file === "." || file === "") return hub + tail;
  const absolute = validate(file);
  if (statSync(absolute).isDirectory()) {
    if (!existsSync(path.join(absolute, "README.md"))) {
      return hub + "/files?revision=master&path=" + encodeURIComponent(file) + tail;
    }
    file += "/README.md";
  }
  // ModelScope rejects dot-env URLs even for this checked-in public template.
  if (file === ".env.example") return source + "/blob/main/.env.example" + tail;
  const raw = /(?:^|\/)SHA256SUMS$|\.(?:png|webp|jpe?g|gif|svg|avif|mp4|mov|webm|pdf|zip|dmg|wav|mp3)$/i.test(file)
    || /^examples\/.*\.(?:jsonl?|csv)$/i.test(file);
  const target = file.split("/").map(segment => encodeURIComponent(segment)
    .replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
  return hub + (raw ? "/resolve/master/" : "/file/view/master/") + target + tail;
}

// Read the target, leaving the optional Markdown title and its delimiters alone.
function targetEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "(") depth++;
    else if (c === ")") {
      if (!depth) return i;
      depth--;
    } else if (/\s/.test(c)) return i;
  }
  return text.length;
}

function render(text, from) {
  let fence;
  const token = /(`+).*?\1(?!`)|<code\b[^>]*>.*?<\/code>|\]\(\s*|^ {0,3}\[[^\]]+\]:[ \t]*|<\/?[a-z][^>]*>/gi;
  return text.split("\n").map(line => {
    if (fence) {
      if (fence.test(line)) fence = undefined;
      return line;
    }
    const block = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (block) {
      fence = new RegExp(`^ {0,3}${block[1][0]}{${block[1].length},}\\s*$`);
      return line;
    }
    // HTML media is commonly nested several levels inside a centered banner.
    if (/^(?: {4}|\t)/.test(line) && !/^\s*<(?:a|img|source|video)\b/i.test(line)) return line;
    let result = "", cursor = 0;
    token.lastIndex = 0;
    for (let m; (m = token.exec(line));) {
      const part = m[0];
      if (part.startsWith("`") || /^<code\b/i.test(part)) continue;
      result += line.slice(cursor, m.index);
      if (part.startsWith("<")) {
        result += /^<https?:/i.test(part) ? "<" + destination(part.slice(1, -1), from) + ">" :
          part.replace(/(\s(?:src|href|poster)\s*=\s*)(["'])(.*?)\2/gi,
            (_, attr, quote, url) => attr + quote + destination(url, from) + quote);
      } else {
        const start = token.lastIndex;
        const angled = line[start] === "<";
        const end = angled ? line.indexOf(">", start) : targetEnd(line, start);
        if (end < 0) return line;
        const url = destination(line.slice(start + Number(angled), end), from);
        result += part + (angled ? "<" + url + ">" : url);
        token.lastIndex = end + Number(angled);
      }
      cursor = token.lastIndex;
    }
    return result + line.slice(cursor);
  }).join("\n");
}

function main() {
  const { values: { out, include = [] } } = parseArgs({ options: {
    out: { type: "string" }, include: { type: "string", multiple: true },
  } });
  if (!out) throw new Error("Expected --out <empty-directory> [--include path/to/guide.md]");
  if (existsSync(out) && (!lstatSync(out).isDirectory() || readdirSync(out).length)) {
    throw new Error("--out must be an empty directory");
  }
  const files = new Map();
  for (const name of new Set([...defaults, ...include])) {
    if (!/\.md$/i.test(name) || path.posix.normalize(name) !== name) throw new Error(`Invalid Markdown path: ${name}`);
    const from = name === "README.md" ? card : name;
    files.set(name, render(readFileSync(validate(from), "utf8"), from));
  }
  // No output until every input and local destination has been checked.
  for (const [name, content] of files) {
    const target = path.join(out, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, { flag: "wx" });
  }
  console.log([...files.keys()].join("\n"));
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
