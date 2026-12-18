// pi-caveman — pi & oh-my-pi extension
//
// Caveman mode for pi & oh-my-pi: auto-activates per session, /caveman commands,
// per-turn reinforcement injection.
//
// Flag file: ~/.pi/.caveman-active or ~/.omp/.caveman-active
// Config: ~/.config/caveman/config.json or CAVEMAN_DEFAULT_MODE env
// Upstream: https://github.com/JuliusBrussee/caveman

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  existsSync, mkdirSync, readFileSync,
  writeFileSync, unlinkSync, appendFileSync, renameSync,
} from "node:fs";
import { join, dirname, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

// ES module __dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ── Constants & Canonical Mode Mapping ─────────────────────────────────────

export const VALID_MODES = ["caveman", "ultracave", "megacave"] as const;
export type Mode = (typeof VALID_MODES)[number];

// pi wraps every non-preamble section in a tag of the same name and requires
// /^[a-z][a-z0-9_-]*$/; the tag doubles as the transcript's section key.
const CAVEMAN_SECTION = "caveman_rules";

export const LEGACY_MODE_MAP: Record<string, Mode> = {
  "full": "caveman",
  "lite": "caveman",
  "ultra": "ultracave",
  "wenyan": "megacave",
  "wenyan-lite": "megacave",
  "wenyan-full": "megacave",
  "wenyan-ultra": "megacave",
};

export function canonicalMode(raw: string): Mode | null {
  const lower = raw.trim().toLowerCase();
  if ((VALID_MODES as readonly string[]).includes(lower)) return lower as Mode;
  return LEGACY_MODE_MAP[lower] ?? null;
}

// ── Session stats ───────────────────────────────────────────────────────────

interface SessionStats {
  turns: number;
  outputTokens: number;
  cacheReadTokens: number;
  inputTokens: number;
  /** Reasoning/thinking tokens, when the provider reports them. A subset of output. */
  reasoningTokens: number;
}

// Fresh zeroed counters: the object is mutated per turn, so every reset needs
// a new instance rather than a shared constant.
const freshStats = (): SessionStats => ({
  turns: 0, outputTokens: 0, cacheReadTokens: 0, inputTokens: 0, reasoningTokens: 0,
});

export const COMPRESSION_RATIOS: Record<string, number> = {
  caveman: 0.65,
  ultracave: 0.75,
  megacave: 0.80,
};

export function estimateSavings(outputTokens: number, mode: string) {
  const canon = canonicalMode(mode) || mode;
  const ratio = COMPRESSION_RATIOS[canon];
  if (!ratio) return null;
  const estWithout = Math.round(outputTokens / (1 - ratio));
  const estSaved = estWithout - outputTokens;
  return { estWithout, estSaved, pct: Math.round(ratio * 100) };
}

// ── Display helpers ────────────────────────────────────────────────────────

const ESC = "\x1b[";
const RST = `${ESC}0m`;
const DIM = `${ESC}2m`;
const BOLD = `${ESC}1m`;
const GREEN = `${ESC}32m`;
const CYAN = `${ESC}36m`;
const GRAY = `${ESC}90m`;

export function modeColor(mode: string): string {
  if (mode === "off") return GRAY;
  if (mode === "megacave") return CYAN;
  return GREEN; // caveman, ultracave
}

function bar(pct: number, width = 20): string {
  const filled = Math.round((pct / 100) * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function truncatePath(p: string, max = 40): string {
  if (p.length <= max) return p;
  const parts = p.split(sep);
  const tail = parts.slice(-2).join(sep);
  return "…" + sep + tail;
}

// ── Paths & Host Resolution ─────────────────────────────────────────────────

export function resolveHostDir(): string {
  // process.title is the only marker a host sets for itself and no other
  // process can inherit: pi sets "pi" (setupCli), oh-my-pi sets "omp" (cli).
  // Every OMP_* variable leaks into child shells, so a `pi` started from an
  // omp session would misdetect as omp if env were consulted first.
  const title = process.title;
  const sessionFile = process.env.PI_SESSION_FILE ?? "";
  const isOmp =
    title.includes("omp") ||
    (title !== "pi" &&
      (Boolean(process.env.OMP_BIN_NAME) ||
        Boolean(process.env.OMP_PACKAGE_DIR) ||
        process.env.PI_CONFIG_DIR === ".omp" ||
        sessionFile.includes("/.omp/") ||
        sessionFile.includes("\\.omp\\") ||
        (typeof process.argv[1] === "string" && process.argv[1].includes("@oh-my-pi"))));
  const dirName = isOmp ? "omp" : "pi";
  const xdg = process.env.XDG_CONFIG_HOME;
  return xdg ? join(xdg, dirName) : join(homedir(), `.${dirName}`);
}

export function getFlagPath(): string {
  return join(resolveHostDir(), ".caveman-active");
}

// ── Config resolution (mirrors caveman/src/hooks/caveman-config.js) ─────────

export function cavemanConfigDir(): string {
  const xdgHome = process.env.XDG_CONFIG_HOME;
  if (xdgHome) return join(xdgHome, "caveman");
  if (process.platform === "win32") {
    return join(
      process.env.APPDATA || join(homedir(), "AppData", "Roaming"),
      "caveman",
    );
  }
  return join(homedir(), ".config", "caveman");
}

export function findRepoConfig(start: string, accept?: (path: string) => boolean): string | null {
  let dir = start;
  for (let i = 0; i < 64; i++) {
    const a = join(dir, ".caveman", "config.json");
    if (existsSync(a) && (!accept || accept(a))) return a;
    const b = join(dir, ".caveman.json");
    if (existsSync(b) && (!accept || accept(b))) return b;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// Hand-edited config may have a BOM, UTF-16LE encoding, comments, or trailing commas.
function parseConfigFile(configPath: string): unknown {
  const buf = readFileSync(configPath);
  const text = (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le", 2) : buf.toString("utf8"))
    .replace(/^\uFEFF/, "");
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(text
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s || "")
      .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (m, s, close) => s || close));
  }
}

function canonicalDefaultMode(raw: unknown): Mode | "off" | null {
  if (typeof raw !== "string") return null;
  const lower = raw.trim().toLowerCase();
  return lower === "off" ? "off" : canonicalMode(lower);
}

export function readConfigMode(configPath: string): Mode | "off" | null {
  try {
    const parsed = parseConfigFile(configPath) as { defaultMode?: unknown } | null;
    return canonicalDefaultMode(parsed?.defaultMode);
  } catch {
    return null;
  }
}

function resolveSetting<T>(
  envValue: T | null,
  readFile: (path: string) => T | null,
  startDir = process.cwd(),
): T | null {
  if (envValue !== null) return envValue;
  const repo = findRepoConfig(startDir, (path) => readFile(path) !== null);
  if (repo) return readFile(repo);
  const user = readFile(join(cavemanConfigDir(), "config.json"));
  if (user !== null) return user;
  if (process.platform === "win32" && !process.env.XDG_CONFIG_HOME) {
    return readFile(join(homedir(), ".config", "caveman", "config.json"));
  }
  return null;
}

export function resolveDefault(): Mode | "off" {
  return resolveSetting(canonicalDefaultMode(process.env.CAVEMAN_DEFAULT_MODE), readConfigMode) ?? "caveman";
}

function parseSwitch(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(value)) return true;
  if (["0", "false", "off", "no"].includes(value)) return false;
  return null;
}

function readReinforce(configPath: string): boolean | null {
  try {
    const parsed = parseConfigFile(configPath) as { reinforce?: unknown } | null;
    return parsed && typeof parsed === "object" ? parseSwitch(parsed.reinforce) : null;
  } catch {
    return null;
  }
}

export function getReinforce(startDir = process.cwd()): boolean {
  return resolveSetting(parseSwitch(process.env.CAVEMAN_REINFORCE), readReinforce, startDir) !== false;
}

// ── Flag I/O ────────────────────────────────────────────────────────────────

export function readFlag(): Mode | null {
  const flagPath = getFlagPath();
  try {
    if (existsSync(flagPath)) {
      const content = readFileSync(flagPath, "utf-8").trim();
      return canonicalMode(content);
    }
  } catch {}

  // Fallback: cross-host check if running under omp but flag written in ~/.pi (or vice versa)
  try {
    const xdg = process.env.XDG_CONFIG_HOME;
    const fallbackDir = flagPath.includes(".omp")
      ? (xdg ? join(xdg, "pi") : join(homedir(), ".pi"))
      : (xdg ? join(xdg, "omp") : join(homedir(), ".omp"));
    const fallbackPath = join(fallbackDir, ".caveman-active");
    if (existsSync(fallbackPath)) {
      const content = readFileSync(fallbackPath, "utf-8").trim();
      return canonicalMode(content);
    }
  } catch {}

  return null;
}

export function writeFlag(mode: Mode): void {
  const flagPath = getFlagPath();
  try {
    const dir = dirname(flagPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const tmp = `${flagPath}.tmp.${process.pid}`;
    writeFileSync(tmp, mode, { mode: 0o600 });
    renameSync(tmp, flagPath);
  } catch {
    // Silent fail — never block session
  }
}

export function deleteFlag(): void {
  const flagPath = getFlagPath();
  try { if (existsSync(flagPath)) unlinkSync(flagPath); } catch {}
  try {
    const xdg = process.env.XDG_CONFIG_HOME;
    const fallbackDir = flagPath.includes(".omp")
      ? (xdg ? join(xdg, "pi") : join(homedir(), ".pi"))
      : (xdg ? join(xdg, "omp") : join(homedir(), ".omp"));
    const fallbackPath = join(fallbackDir, ".caveman-active");
    if (existsSync(fallbackPath)) unlinkSync(fallbackPath);
  } catch {}
}

function logModeChange(newMode: Mode | null): void {
  try {
    const prev = readFlag();
    if (prev === newMode) return;
    const dir = dirname(getFlagPath());
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const entry = JSON.stringify({
      ts: new Date().toISOString(), mode: newMode, prev,
    }) + "\n";
    appendFileSync(join(dir, ".caveman-mode-log.jsonl"), entry, { mode: 0o600 });
  } catch {}
}

export function saveUserConfigMode(mode: string): void {
  try {
    const configDir = cavemanConfigDir();
    const cfgPath = join(configDir, "config.json");
    if (!existsSync(configDir)) mkdirSync(configDir, { recursive: true });
    let existing: Record<string, unknown> = {};
    if (existsSync(cfgPath)) {
      try { existing = parseConfigFile(cfgPath) as Record<string, unknown>; } catch {}
    }
    existing.defaultMode = mode;
    writeFileSync(cfgPath, JSON.stringify(existing, null, 2) + "\n", { mode: 0o600 });
  } catch {}
}

export function applyMode(mode: Mode | "off"): void {
  if (mode === "off") { logModeChange(null); deleteFlag(); }
  else { logModeChange(mode); writeFlag(mode); }
}

interface UI {
  hasUI: boolean;
  ui: { notify(msg: string, level?: "info" | "warning" | "error"): void };
}

// One toast for every transition, including off. Nothing else: status text
// must never reach the model (it used to, as a custom message).
function notifyMode(ui: UI, mode: string): void {
  if (ui.hasUI) ui.ui.notify(`caveman: ${mode}`, "info");
}

// ── SKILL.md and Thesis loading (mirrors caveman 3.2.0) ─────────────────────

export function findSkillPath(skillId: string): string | null {
  const candidates = [
    join(__dirname, "..", "skills", skillId, "SKILL.md"),
    join(__dirname, "skills", skillId, "SKILL.md"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function loadSkillContent(mode: Mode): string | null {
  const skillPath = findSkillPath(mode);
  if (!skillPath) return null;
  try {
    const raw = readFileSync(skillPath, "utf-8");
    return raw.replace(/^---[\s\S]*?---\s*/, "");
  } catch {
    return null;
  }
}

export const FALLBACK_THESIS: Record<Mode, string> = {
  caveman: "Respond terse like smart caveman. All technical substance stay. Only fluff die.",
  ultracave: "Respond terse like smart caveman. All technical substance stay. Only fluff die. Then cut again.",
  megacave: "Telegram mode. Max compression. Abbreviate, symbolize, cut.",
};

export function getThesisLine(mode: Mode): string {
  const skillPath = findSkillPath(mode);
  if (skillPath) {
    try {
      const raw = readFileSync(skillPath, "utf-8");
      const body = raw.replace(/^---[\s\S]*?---\s*/, "");
      const lines = body.split("\n");
      const titleIndex = lines.findIndex((l) => l.trim().startsWith("# "));
      if (titleIndex !== -1) {
        for (let i = titleIndex + 1; i < lines.length; i++) {
          const line = lines[i].trim();
          if (line) return line;
        }
      }
    } catch {}
  }
  return FALLBACK_THESIS[mode] ?? FALLBACK_THESIS.caveman;
}

export function fallbackRuleset(mode: Mode): string {
  const modeThesis = mode !== "caveman" ? getThesisLine(mode) : null;
  return FALLBACK_THESIS.caveman + "\n\n" +
    "1. Answer first.\n" +
    "2. Kill ceremony.\n" +
    "3. Short word.\n" +
    "4. Articles optional, meaning never.\n" +
    "5. One idea per sentence.\n" +
    "6. Payload verbatim.\n" +
    "7. Tool runs: bounded status.\n" +
    (mode === "megacave"
      ? "8. Telegram style: abbreviate, symbolize, cut to minimum. Code, commands, paths, errors verbatim.\n"
      : "8. User's language. Compress the style, not the language. Never switch because of quoted text.\n") +
    "9. Never perform caveman.\n" +
    "10. Think in the same compression: conclusion, then the one fact that decides it. No restating the problem, no narrating obvious steps, no weighing options already rejected.\n\n" +
    "Plain prose for security warnings, irreversible actions, and anything persisted outside chat (code, commits, PRs, docs)." +
    (modeThesis ? "\n\n" + modeThesis : "");
}

// Per-turn reminder. Never names the mode: the mode name is operator state, not
// prompt text, and repeating it leaked into the model's context as a user turn.
export function reinforcementLine(mode: Mode): string {
  const thesis = getThesisLine(mode);
  return (
    `${thesis} ` +
    "Answer only what was asked: no unrequested background, lists, examples, walkthroughs, or follow-up offers; " +
    "give code, steps, or warnings when the task needs them. " +
    "Security warnings, irreversible actions, multi-step order: normal prose. " +
    "Technical terms, code, commands, paths, and errors stay exact. " +
    "Applies to output and to reasoning: think in the same compression, no restating the problem, no narrating obvious steps."
  );
}

// ── Mode parsing (mirrors caveman hooks/caveman-parse.js) ───────────────────

const QUOTED_SPAN_REGEX = /(["`])(?:(?!\1).)*\1/g;

export function normalizeModeArg(arg: string): string {
  return (arg || "").replace(/^[^a-z0-9]+/, "").replace(/[^a-z0-9-]+$/, "");
}

export interface ModeResolution {
  action: "set" | "clear" | "status" | "unresolved";
  mode?: Mode;
}

export function resolveModeArg(rawArg: string, getDefault: () => Mode | "off"): ModeResolution {
  const arg = normalizeModeArg(rawArg);
  if (!arg) {
    if (rawArg) return { action: "unresolved" };
    const def = getDefault();
    return def === "off" ? { action: "clear" } : { action: "set", mode: def };
  }
  if (arg === "off" || arg === "stop" || arg === "disable") return { action: "clear" };
  if (arg === "status") return { action: "status" };
  const canon = canonicalMode(arg);
  if (canon) return { action: "set", mode: canon };
  return { action: "unresolved" };
}

// Whitelist gap between activation verb and "caveman" to prevent false positives
const ACTIVATION_VERBS = "(?:activate|enable|start|turn on|use|switch to|want|give me)";
const ACTIVATION_GAP = "(?:\\s+(?:the|to|into|on|in|please|now|it|me|my|this|that|mode))*";
const ACTIVATION_VERB_PHRASE = new RegExp(
  "\\b" + ACTIVATION_VERBS + "\\b" + ACTIVATION_GAP + "\\s+caveman\\b"
);
const ACTIVATION_TALK_LIKE = /\btalk\s+like\s+(?:a\s+|an\s+|the\s+)?caveman\b/;

// Negation guard: "don't activate caveman" must not activate caveman
const NEGATOR = /\b(?:don['’]?t|do not|doesn['’]?t|does not|won['’]?t|will not|never|no need to|rather not)\b/;
const CLAUSE_BOUNDARY = /[.;!?,:—–]|\s-+\s|\bbut\b|\bthen\b/g;

export function negatedBefore(text: string, index: number): boolean {
  CLAUSE_BOUNDARY.lastIndex = 0;
  let clauseStart = 0;
  let m: RegExpExecArray | null;
  while ((m = CLAUSE_BOUNDARY.exec(text)) !== null) {
    if (m.index >= index) break;
    clauseStart = m.index + m[0].length;
  }
  return NEGATOR.test(text.slice(clauseStart, index));
}

const BREVITY_TRIGGER = /\b(less tokens|fewer tokens|be brief|be terse|shorter answers)\b(?!\s+(in|for|on|about|when|during|with)\b)/;

const ACTIVATION_TRIGGERS: RegExp[] = [
  ACTIVATION_VERB_PHRASE,
  ACTIVATION_TALK_LIKE,
  /\bcaveman\s+mode\s+(on|please|now)\b/,
  /^caveman(\s+mode)?\s*[.!]*$/,
  BREVITY_TRIGGER,
].map((re) => new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"));

export function wantsActivation(text: string): boolean {
  for (const re of ACTIVATION_TRIGGERS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (!negatedBefore(text, m.index)) return true;
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  }
  return false;
}

export function parseModeChange(promptRaw: string): Mode | "off" | null {
  let prompt = (promptRaw || "").trim();
  if (!prompt) return null;

  const collapsed = prompt.toLowerCase().replace(/\s+/g, " ");
  const naturalLanguage = !prompt.startsWith("/");
  const nlPrompt = naturalLanguage ? collapsed.replace(QUOTED_SPAN_REGEX, " ") : "";

  // Natural-language deactivation (checked first)
  if (naturalLanguage) {
    const wantsOff =
      /\b(stop|disable|deactivate|quit|exit|kill)\s+(the\s+)?caveman\b/.test(nlPrompt) ||
      /\bcaveman(\s+mode)?\s+(off|stop|disabled?)\b/.test(nlPrompt) ||
      /\bturn\s+off\s+(the\s+)?caveman\b/.test(nlPrompt) ||
      /^(please\s+)?(go\s+|back\s+to\s+|switch\s+(back\s+)?to\s+|return\s+to\s+)?normal\s+mode\b/.test(nlPrompt) ||
      (/\bnormal\s+mode\b/.test(nlPrompt) && /\bcaveman\b/.test(nlPrompt));

    if (wantsOff) return "off";

    // Direct invocation keywords
    const ultraIdx = nlPrompt.search(/\bultracave\b/);
    if (ultraIdx !== -1 && !negatedBefore(nlPrompt, ultraIdx)) {
      return "ultracave";
    }
    const megaIdx = nlPrompt.search(/\bmegacave\b/);
    if (megaIdx !== -1 && !negatedBefore(nlPrompt, megaIdx)) {
      return "megacave";
    }

    // Natural-language activation (exclude questions)
    const isQuestion =
      /^(what|whats|what's|how|why|when|where|who|does|do|did|is|are|can|could|would|should|tell me|explain)\b/.test(nlPrompt);

    if (!isQuestion && wantsActivation(nlPrompt)) {
      const def = resolveDefault();
      return def !== "off" ? def : null;
    }
  }

  // Slash commands
  if (prompt.startsWith("/")) {
    const parts = prompt.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const rawArg = parts[1] || "";

    if (cmd === "/caveman" || cmd === "/caveman:caveman") {
      const res = resolveModeArg(rawArg, resolveDefault);
      if (res.action === "set" && res.mode) return res.mode;
      if (res.action === "clear") return "off";
      return null;
    }
  }

  return null;
}

// ── Argument completions ────────────────────────────────────────────────────

const MODE_CHOICES = [
  { value: "caveman",   label: "caveman",   description: "smart caveman voice (default)" },
  { value: "ultracave", label: "ultracave", description: "maximum compression, grammar stripped" },
  { value: "megacave",  label: "megacave",  description: "telegram mode: max compression, abbreviations, symbols" },
  { value: "status",    label: "status",    description: "show current mode and stats" },
  { value: "off",       label: "off",       description: "disabled" },
];

function getModeCompletions(prefix: string) {
  const lower = prefix.toLowerCase();
  const matches = MODE_CHOICES.filter(m =>
    m.value.startsWith(lower) || m.label.startsWith(lower)
  );
  return matches.length > 0 ? matches : null;
}

// ── Status display ──────────────────────────────────────────────────────────

// UI-only: status must never enter the model context. Sending it as a custom
// message turned it into a model-visible user turn, so it now goes through the
// TUI toast and nowhere else.
function displayStatus(
  ctx: { hasUI: boolean; ui: { notify(msg: string, level?: "info" | "warning" | "error"): void } },
  stats: SessionStats,
): void {
  const active = readFlag();
  const def = resolveDefault();
  const configPath = join(cavemanConfigDir(), "config.json");
  const repoConfig = findRepoConfig(process.cwd());
  const mode = active || "off";

  const mc = modeColor(mode);

  const lines: string[] = [
    `${BOLD}Caveman${RST}: ${mc}${mode}${RST}${def !== mode ? ` ${DIM}(default: ${def})${RST}` : ""}`,
    "",
    ` ${stats.turns} turns ${DIM}│${RST} ${stats.outputTokens.toLocaleString()} out ${DIM}│${RST} ${stats.cacheReadTokens.toLocaleString()} cached ${DIM}│${RST} ${stats.inputTokens.toLocaleString()} in`,
  ];
  if (stats.reasoningTokens > 0) {
    // Reasoning is a subset of output; showing it proves the thinking rules
    // bite, since compressed thinking is the token win that never shows up
    // in the visible answer.
    const share = Math.round((stats.reasoningTokens / stats.outputTokens) * 100);
    lines.push(
      ` ${DIM}└─${RST} ${stats.reasoningTokens.toLocaleString()} of that reasoning ${DIM}(${share}% of output)${RST}`,
    );
  }

  const savings = estimateSavings(stats.outputTokens, mode);
  if (savings && savings.estSaved > 0) {
    lines.push(
      "",
      ` saved ${GREEN}${savings.estSaved.toLocaleString()}${RST} tokens ${DIM}(~${savings.pct}%)${RST}  ${GREEN}${bar(savings.pct)}${RST}`,
    );
  }

  const configLines: string[] = [];
  if (process.env.CAVEMAN_DEFAULT_MODE) {
    configLines.push(` env   ${DIM}CAVEMAN_DEFAULT_MODE=${process.env.CAVEMAN_DEFAULT_MODE}${RST}`);
  }
  if (existsSync(configPath)) configLines.push(` user  ${DIM}${truncatePath(configPath)}${RST}`);
  if (repoConfig) configLines.push(` repo  ${DIM}${truncatePath(repoConfig)}${RST}`);
  configLines.push(` flag  ${DIM}${truncatePath(getFlagPath())}${RST}`);

  if (configLines.length) {
    lines.push("", ...configLines);
  }

  const msg = lines.join("\n");
  if (ctx.hasUI) ctx.ui.notify(msg, "info");
}

// ── Extension factory ───────────────────────────────────────────────────────

function isContinuationReason(reason: string | undefined): boolean {
  return reason === "resume" || reason === "reload" || reason === "fork";
}

export default function cavemanExtension(pi: ExtensionAPI) {
  let lastInjectedMode: Mode | null = null;
  // Factory-scoped, not module-scoped: oh-my-pi re-invokes the factory for each
  // child (subagent) session while sharing the imported module, so module-level
  // counters let a subagent corrupt the parent's stats and off-state.
  let sessionStats: SessionStats = freshStats();
  let sessionExplicitOff = false;

  const resetSessionState = (): void => {
    sessionStats = freshStats();
    sessionExplicitOff = false;
    lastInjectedMode = null;
  };

  // One reader for "what mode is on right now": flag first, then the configured
  // default unless this session was explicitly turned off. Null means inactive.
  const activeMode = (): Mode | null => {
    const flag = readFlag();
    if (flag) return flag;
    if (sessionExplicitOff) return null;
    const def = resolveDefault();
    return def === "off" ? null : def;
  };

  const activateSession = (ctx: UI): void => {
    const mode = activeMode();
    if (!mode) {
      deleteFlag();
      notifyMode(ctx, "off");
      return;
    }
    applyMode(mode);
    notifyMode(ctx, mode);
  };

  // ── session boundaries: auto-activate ──────────────────────────────────
  // pi reports lifecycle through session_start with a reason (startup|new|
  // reload|resume|fork). oh-my-pi fires session_start only on initial load
  // and reports mid-process switches as a separate session_switch event with
  // a reason (new|resume|fork); pi never dispatches that event, so the extra
  // registration is a no-op there. Its name is absent from ExtensionAPI's
  // strict on() overloads, hence the loose typing.
  const onSessionEvent = (pi as unknown as {
    on: (event: string, handler: (event: unknown, ctx: UI) => Promise<void>) => unknown;
  }).on;

  const handleSessionBoundary = async (event: unknown, ctx: UI): Promise<void> => {
    const e = event as Record<string, unknown> | undefined;
    if (!isContinuationReason(e?.reason as string | undefined)) resetSessionState();
    activateSession(ctx);
  };

  onSessionEvent("session_start", handleSessionBoundary);
  onSessionEvent("session_switch", handleSessionBoundary);
  // oh-my-pi emits session_clear from its /clear path (agent-session.ts,
  // resetSessionContext); pi has no equivalent event. Registering it keeps the
  // counters honest on omp and is inert on pi.
  onSessionEvent("session_clear", handleSessionBoundary);

  // ── turn_end: accumulate token stats ─────────────────────────────────
  pi.on("turn_end", (event) => {
    const e = event as unknown as Record<string, unknown>;
    const msg = e?.message as Record<string, unknown> | undefined;
    const usage = msg?.usage as Record<string, number> | undefined;
    if (usage) {
      sessionStats.turns++;
      sessionStats.outputTokens += usage.output ?? 0;
      sessionStats.cacheReadTokens += usage.cacheRead ?? 0;
      sessionStats.inputTokens += usage.input ?? 0;
      // pi reports `reasoning`, oh-my-pi `reasoningTokens`; both are a subset
      // of `output`, so the totals stay additive and comparable.
      sessionStats.reasoningTokens += usage.reasoning ?? usage.reasoningTokens ?? 0;
    }
  });

  // ── /caveman command ──────────────────────────────────────────────────
  pi.registerCommand("caveman", {
    description: "Switch and persist caveman mode (caveman|ultracave|megacave|status|off)",
    getArgumentCompletions: (prefix) => getModeCompletions(prefix),
    handler: async (args, ctx) => {
      const rawArg = (args || "").trim();

      // Bare /caveman -> activate default and persist
      if (!rawArg) {
        const def = resolveDefault();
        const mode = def === "off" ? "caveman" : def;
        sessionExplicitOff = false;
        applyMode(mode);
        saveUserConfigMode(mode);
        notifyMode(ctx, mode);
        return;
      }

      const res = resolveModeArg(rawArg, resolveDefault);

      if (res.action === "status") {
        displayStatus(ctx, sessionStats);
        return;
      }

      if (res.action === "set" && res.mode) {
        sessionExplicitOff = false;
        applyMode(res.mode);
        saveUserConfigMode(res.mode);
        notifyMode(ctx, res.mode);
        return;
      }

      if (res.action === "clear") {
        sessionExplicitOff = true;
        applyMode("off");
        saveUserConfigMode("off");
        notifyMode(ctx, "off");
        return;
      }

      // Unknown
      if (ctx.hasUI) {
        ctx.ui.notify(
          `unknown mode "${rawArg}". Use: caveman|ultracave|megacave|status|off`,
          "warning",
        );
      }
    },
  });

  // ── /caveman-status command ────────────────────────────────────────────
  pi.registerCommand("caveman-status", {
    description: "Show current caveman mode and config",
    handler: async (_args, ctx) => {
      displayStatus(ctx, sessionStats);
    },
  });

  // ── before_agent_start: ruleset injection ─────────────────────────────
  // The ruleset is prompt text, not conversation: it goes into the system
  // prompt. On pi that is a named, mutable section (cache-stable, persisted as
  // a system-section patch, never a user turn). oh-my-pi exposes no
  // systemPromptOptions and treats a returned systemPrompt as a one-turn
  // override, so there the ruleset must ride along on every turn.
  pi.on("before_agent_start", async (event) => {
    const e = event as {
      systemPrompt?: string | string[];
      systemPromptOptions?: { sections?: Record<string, string> };
    };
    const sections = e.systemPromptOptions?.sections;

    const active = activeMode();
    if (!active) {
      lastInjectedMode = null;
      // Drop the section so the diff removes it from the transcript.
      if (sections) delete sections[CAVEMAN_SECTION];
      return;
    }

    const modeChanged = active !== lastInjectedMode;
    lastInjectedMode = active;

    if (sections) {
      // pi keeps this section in the transcript and replays it from the prompt
      // cache. Always writing the full ruleset keeps the per-turn diff a no-op;
      // writing a shorter reminder would REPLACE the ruleset (the diff sees a
      // changed section, not an addition), deleting rules 1-6 and the
      // mode-specific guidance. Reinforcement is therefore an omp-only knob.
      sections[CAVEMAN_SECTION] = loadSkillContent(active) ?? fallbackRuleset(active);
      return;
    }

    // oh-my-pi: the returned systemPrompt overrides only this turn, so the
    // ruleset must ride along every turn or caveman silently stops applying.
    // Appending a block preserves every original block verbatim, which its
    // tool-command routing checks.
    const content = modeChanged || !getReinforce()
      ? loadSkillContent(active) ?? fallbackRuleset(active)
      : reinforcementLine(active);
    return { systemPrompt: [...(e.systemPrompt ?? []), content] };
  });

  // ── input: intercept user prompts for mode changes ─────────────────────
  pi.on("input", async (event, _ctx) => {
    if (!event || typeof event !== "object" || !("text" in event)) return;
    const text = event.text;
    if (typeof text !== "string") return;
    const change = parseModeChange(text);
    if (change) {
      sessionExplicitOff = change === "off";
      applyMode(change);
      saveUserConfigMode(change);
    }
  });
}
