import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import cavemanExtension, {
  VALID_MODES,
  canonicalMode,
  resolveModeArg,
  parseModeChange,
  loadSkillContent,
  getThesisLine,
  fallbackRuleset,
  reinforcementLine,
  estimateSavings,
  resolveDefault,
  getReinforce,
  saveUserConfigMode,
} from "../extensions/caveman.ts";

test("all three skills can be loaded directly without filtering", () => {
  for (const mode of VALID_MODES) {
    const content = loadSkillContent(mode);
    assert.ok(content, `skill content for ${mode} should exist`);
    assert.ok(content.length > 200, `skill content for ${mode} should be non-trivial`);
    // Should NOT have raw YAML frontmatter markers
    assert.ok(!content.startsWith("---"), `skill content for ${mode} should strip frontmatter`);
  }

  // caveman has the 9 rules and answer first
  const caveman = loadSkillContent("caveman");
  assert.ok(caveman.includes("Answer first"));
  assert.ok(caveman.includes("ASD-STE100"));

  // ultracave is fragments only
  const ultracave = loadSkillContent("ultracave");
  assert.ok(ultracave.includes("Ultracave is caveman with the grammar stripped"));

  // megacave is English telegram mode
  const megacave = loadSkillContent("megacave");
  assert.ok(megacave.includes("Telegram mode"));
  assert.ok(!megacave.includes("文言"));
  assert.ok(!megacave.includes("以文言答"));
});

test("canonicalMode normalizes current and legacy modes", () => {
  assert.equal(canonicalMode("caveman"), "caveman");
  assert.equal(canonicalMode("ultracave"), "ultracave");
  assert.equal(canonicalMode("megacave"), "megacave");

  // Legacy mappings
  assert.equal(canonicalMode("full"), "caveman");
  assert.equal(canonicalMode("lite"), "caveman");
  assert.equal(canonicalMode("ultra"), "ultracave");
  assert.equal(canonicalMode("wenyan"), "megacave");
  assert.equal(canonicalMode("wenyan-lite"), "megacave");
  assert.equal(canonicalMode("wenyan-full"), "megacave");
  assert.equal(canonicalMode("wenyan-ultra"), "megacave");

  // Invalid / off
  assert.equal(canonicalMode("unknown"), null);
  assert.equal(canonicalMode("off"), null);
});

test("resolveModeArg resolves modes, status, and clear", () => {
  const getDefault = () => "caveman";

  assert.deepEqual(resolveModeArg("", getDefault), { action: "set", mode: "caveman" });
  assert.deepEqual(resolveModeArg("off", getDefault), { action: "clear" });
  assert.deepEqual(resolveModeArg("stop", getDefault), { action: "clear" });
  assert.deepEqual(resolveModeArg("status", getDefault), { action: "status" });

  assert.deepEqual(resolveModeArg("caveman", getDefault), { action: "set", mode: "caveman" });
  assert.deepEqual(resolveModeArg("ultracave", getDefault), { action: "set", mode: "ultracave" });
  assert.deepEqual(resolveModeArg("megacave", getDefault), { action: "set", mode: "megacave" });

  // Legacy aliases
  assert.deepEqual(resolveModeArg("full", getDefault), { action: "set", mode: "caveman" });
  assert.deepEqual(resolveModeArg("ultra", getDefault), { action: "set", mode: "ultracave" });
  assert.deepEqual(resolveModeArg("wenyan", getDefault), { action: "set", mode: "megacave" });

  // Unknown
  assert.deepEqual(resolveModeArg("invalid-mode", getDefault), { action: "unresolved" });
});

test("parseModeChange handles natural language activations", withConfigSandbox(() => {
  assert.equal(parseModeChange("talk like caveman"), "caveman");
  assert.equal(parseModeChange("please switch to caveman mode"), "caveman");
  assert.equal(parseModeChange("be brief"), "caveman");
  assert.equal(parseModeChange("less tokens"), "caveman");
  assert.equal(parseModeChange("activate ultracave"), "ultracave");
  assert.equal(parseModeChange("switch to megacave"), "megacave");
}));

test("parseModeChange rejects false positives and questions", () => {
  assert.equal(parseModeChange("what is caveman mode?"), null);
  assert.equal(parseModeChange("i want to start building a caveman-themed game"), null);
  assert.equal(parseModeChange("start a caveman fire"), null);
});

test("parseModeChange handles negation properly", withConfigSandbox(() => {
  assert.equal(parseModeChange("don't activate caveman"), null);
  assert.equal(parseModeChange("never use caveman"), null);
  assert.equal(parseModeChange("don't use vim, activate caveman"), "caveman");
}));

test("parseModeChange handles deactivations", () => {
  assert.equal(parseModeChange("stop caveman"), "off");
  assert.equal(parseModeChange("caveman off"), "off");
  assert.equal(parseModeChange("normal mode"), "off");
  assert.equal(parseModeChange("switch back to normal mode"), "off");
});

test("parseModeChange handles slash commands", withConfigSandbox(() => {
  assert.equal(parseModeChange("/caveman"), "caveman");
  assert.equal(parseModeChange("/caveman ultracave"), "ultracave");
  assert.equal(parseModeChange("/caveman megacave"), "megacave");
  assert.equal(parseModeChange("/caveman ultra"), "ultracave");
  assert.equal(parseModeChange("/caveman lite"), "caveman");
  assert.equal(parseModeChange("/caveman wenyan"), "megacave");
  assert.equal(parseModeChange("/caveman off"), "off");

  // Standalone /ultracave and /megacave commands were removed;
  // only /caveman <mode> (and its plugin-namespaced form) switches modes
  assert.equal(parseModeChange("/ultracave"), null);
  assert.equal(parseModeChange("/megacave"), null);
  assert.equal(parseModeChange("/caveman:ultracave"), null);
  assert.equal(parseModeChange("/caveman:megacave"), null);
  assert.equal(parseModeChange("/caveman:caveman ultra"), "ultracave");
}));

test("thesis and reinforcement line match upstream specification", () => {
  assert.equal(
    getThesisLine("caveman"),
    "Respond terse like smart caveman. All technical substance stay. Only fluff die.",
  );
  assert.equal(
    getThesisLine("ultracave"),
    "Respond terse like smart caveman. All technical substance stay. Only fluff die. Then cut again.",
  );
  assert.equal(
    getThesisLine("megacave"),
    "Telegram mode. Max compression. Abbreviate, symbolize, cut.",
  );

  for (const mode of VALID_MODES) {
    const line = reinforcementLine(mode);
    // The mode name is operator state; it must never reach the prompt text.
    assert.ok(!/cave\b/i.test(line), `${mode} reinforcement must not name the mode`);
    assert.ok(line.startsWith(getThesisLine(mode)));
    assert.ok(line.includes("Answer only what was asked"));
    assert.ok(line.includes("Technical terms, code, commands, paths, and errors stay exact."));
    assert.ok(line.includes("Applies to output and to reasoning"));
  }
});

test("fallback rulesets retain all core rules and mode-specific language guidance", () => {
  for (const mode of VALID_MODES) {
    const ruleset = fallbackRuleset(mode);
    assert.ok(ruleset.includes("1. Answer first."));
    assert.ok(ruleset.includes("9. Never perform caveman."));
    if (mode === "megacave") {
      assert.ok(ruleset.includes("8. Telegram style"));
      assert.ok(ruleset.endsWith("Telegram mode. Max compression. Abbreviate, symbolize, cut."));
    } else {
      assert.ok(ruleset.includes("8. User's language."));
    }
  }
});

test("estimateSavings computes savings for modes and aliases", () => {
  const cavemanSavings = estimateSavings(1000, "caveman");
  assert.equal(cavemanSavings.pct, 65);
  assert.equal(cavemanSavings.estWithout, 2857);
  assert.equal(cavemanSavings.estSaved, 1857);

  const ultraSavings = estimateSavings(1000, "ultracave");
  assert.equal(ultraSavings.pct, 75);

  const megaSavings = estimateSavings(1000, "megacave");
  assert.equal(megaSavings.pct, 80);

  // Legacy alias
  const fullSavings = estimateSavings(1000, "full");
  assert.equal(fullSavings.pct, 65);
});

function withConfigSandbox(fn) {
  return () => {
    const tmp = mkdtempSync(join(tmpdir(), "pi-caveman-config-test-"));
    const cwd = process.cwd();
    const savedXdg = process.env.XDG_CONFIG_HOME;
    const savedMode = process.env.CAVEMAN_DEFAULT_MODE;
    const savedReinforce = process.env.CAVEMAN_REINFORCE;
    process.env.XDG_CONFIG_HOME = join(tmp, "xdg");
    delete process.env.CAVEMAN_DEFAULT_MODE;
    delete process.env.CAVEMAN_REINFORCE;
    process.chdir(tmp);
    try {
      fn(tmp);
    } finally {
      process.chdir(cwd);
      if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = savedXdg;
      if (savedMode === undefined) delete process.env.CAVEMAN_DEFAULT_MODE;
      else process.env.CAVEMAN_DEFAULT_MODE = savedMode;
      if (savedReinforce === undefined) delete process.env.CAVEMAN_REINFORCE;
      else process.env.CAVEMAN_REINFORCE = savedReinforce;
      rmSync(tmp, { recursive: true, force: true });
    }
  };
}

test(
  "defaultMode accepts BOM, UTF-16LE, comments, and trailing commas",
  withConfigSandbox(() => {
    const configDir = join(process.env.XDG_CONFIG_HOME, "caveman");
    const configPath = join(configDir, "config.json");
    mkdirSync(configDir, { recursive: true });
    const json = '{"defaultMode":"off"}';
    const variants = {
      "UTF-8 BOM": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(json)]),
      "UTF-16LE BOM": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(json, "utf16le")]),
      "line comment": '// mine\n{"defaultMode":"off"} // trailing',
      "block comment": '/* mine */ {"defaultMode": /* why */ "off"}',
      "trailing comma": '{"defaultMode":"off",}',
      "comment-like string": '{"note":"http://x // y,}","defaultMode":"off",}',
    };
    for (const [name, content] of Object.entries(variants)) {
      writeFileSync(configPath, content);
      assert.equal(resolveDefault(), "off", name);
    }
  }),
);

test(
  "mode writes preserve other JSONC config settings",
  withConfigSandbox(() => {
    const configDir = join(process.env.XDG_CONFIG_HOME, "caveman");
    const configPath = join(configDir, "config.json");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(configPath, '{\n  // keep these settings\n  "reinforce": false,\n  "note": "http://x // y,}",\n}');
    saveUserConfigMode("ultracave");
    const saved = JSON.parse(readFileSync(configPath, "utf8"));
    assert.equal(saved.defaultMode, "ultracave");
    assert.equal(saved.reinforce, false);
    assert.equal(saved.note, "http://x // y,}");
  }),
);

test(
  "repo config without defaultMode does not hide sibling or parent config",
  withConfigSandbox((tmp) => {
    mkdirSync(join(tmp, ".caveman"));
    writeFileSync(join(tmp, ".caveman", "config.json"), '{"execute":{"mcp":false}}');
    writeFileSync(join(tmp, ".caveman.json"), '{"defaultMode":"off"}');
    const nested = join(tmp, "sub");
    mkdirSync(join(nested, ".caveman"), { recursive: true });
    writeFileSync(join(nested, ".caveman", "config.json"), "{}");
    process.chdir(nested);
    assert.equal(resolveDefault(), "off");
  }),
);

test(
  "reinforce resolves through env, repo, and user config",
  withConfigSandbox((tmp) => {
    assert.equal(getReinforce(), true);
    const configDir = join(process.env.XDG_CONFIG_HOME, "caveman");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "config.json"), '{"reinforce":false}');
    assert.equal(getReinforce(), false);
    writeFileSync(join(tmp, ".caveman.json"), '{"defaultMode":"ultracave"}');
    assert.equal(getReinforce(), false, "defaultMode-only repo config must not hide user reinforce");
    writeFileSync(join(tmp, ".caveman.json"), '{"reinforce":true}');
    assert.equal(getReinforce(), true);
    process.env.CAVEMAN_REINFORCE = "0";
    assert.equal(getReinforce(), false);
    process.env.CAVEMAN_REINFORCE = "1";
    assert.equal(getReinforce(), true);
    process.env.CAVEMAN_REINFORCE = "maybe";
    assert.equal(getReinforce(), true, "invalid env falls through to repo config");
  }),
);

test(
  "Windows user config falls back from APPDATA to ~/.config",
  withConfigSandbox((tmp) => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    const savedHome = process.env.HOME;
    const savedAppdata = process.env.APPDATA;
    delete process.env.XDG_CONFIG_HOME;
    process.env.HOME = join(tmp, "home");
    process.env.APPDATA = join(tmp, "appdata");
    Object.defineProperty(process, "platform", { value: "win32" });
    try {
      const homeConfig = join(tmp, "home", ".config", "caveman");
      mkdirSync(homeConfig, { recursive: true });
      writeFileSync(join(homeConfig, "config.json"), '{"defaultMode":"off"}');
      assert.equal(resolveDefault(), "off");
      const appdataConfig = join(tmp, "appdata", "caveman");
      mkdirSync(appdataConfig, { recursive: true });
      writeFileSync(join(appdataConfig, "config.json"), '{"defaultMode":"ultra"}');
      assert.equal(resolveDefault(), "ultracave");
    } finally {
      Object.defineProperty(process, "platform", platform);
      if (savedHome === undefined) delete process.env.HOME;
      else process.env.HOME = savedHome;
      if (savedAppdata === undefined) delete process.env.APPDATA;
      else process.env.APPDATA = savedAppdata;
    }
  }),
);

// ── Extension runtime against a mock ExtensionAPI ──────────────────────────
//
// The two hosts expose different before_agent_start surfaces. pi hands the
// handler a mutable `systemPromptOptions.sections` map and keeps no return
// value; oh-my-pi has no such map and replaces the prompt for one turn with the
// returned `systemPrompt` (string[]). Both are exercised below.

function makeMockPi() {
  const handlers = new Map();
  const commands = new Map();
  const sentMessages = [];
  const notifications = [];
  return {
    commands,
    sentMessages,
    notifications,
    on(event, handler) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
    registerCommand(name, options) {
      commands.set(name, options);
    },
    sendMessage(message, options) {
      sentMessages.push({ message, options });
    },
    async emit(event, ctx) {
      const results = [];
      for (const handler of handlers.get(event.type) ?? []) {
        results.push(await handler(event, ctx));
      }
      return results;
    },
  };
}

const silentCtx = () => ({
  hasUI: true,
  ui: { notify() {}, setStatus() {} },
});

// Every runtime test needs the same prologue: a mock host, the bound factory,
// and one startup boundary. Returns the host so the test can emit its own turns.
async function boot(ctx = silentCtx()) {
  const pi = makeMockPi();
  cavemanExtension(pi);
  await pi.emit({ type: "session_start", reason: "startup" }, ctx);
  return pi;
}

function recordingCtx() {
  const notifications = [];
  return {
    notifications,
    ctx: {
      hasUI: true,
      ui: { notify(msg, level) { notifications.push({ msg, level }); }, setStatus() {} },
    },
  };
}

// pi-shaped before_agent_start event: sections is the injection surface.
const piTurn = (systemPromptOptions = { sections: {} }) => ({
  type: "before_agent_start",
  prompt: "hi",
  systemPrompt: "<preamble/>",
  systemPromptOptions,
});

// oh-my-pi-shaped event: no systemPromptOptions, systemPrompt is string[].
const ompTurn = (systemPrompt = ["<preamble/>"]) => ({
  type: "before_agent_start",
  prompt: "hi",
  systemPrompt,
});

// Redirects flag/config paths into a temp dir and pins the default mode, so
// the runtime tests never touch ~/.pi, ~/.omp, or the machine caveman config.
function withSandbox(fn) {
  return async () => {
    const tmp = mkdtempSync(join(tmpdir(), "pi-caveman-test-"));
    const savedXdg = process.env.XDG_CONFIG_HOME;
    const savedMode = process.env.CAVEMAN_DEFAULT_MODE;
    const savedReinforce = process.env.CAVEMAN_REINFORCE;
    process.env.XDG_CONFIG_HOME = tmp;
    process.env.CAVEMAN_DEFAULT_MODE = "off";
    delete process.env.CAVEMAN_REINFORCE;
    try {
      await fn();
    } finally {
      if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = savedXdg;
      if (savedMode === undefined) delete process.env.CAVEMAN_DEFAULT_MODE;
      else process.env.CAVEMAN_DEFAULT_MODE = savedMode;
      if (savedReinforce === undefined) delete process.env.CAVEMAN_REINFORCE;
      else process.env.CAVEMAN_REINFORCE = savedReinforce;
      rmSync(tmp, { recursive: true, force: true });
    }
  };
}

test(
  "status command reports through the UI and never enters model context",
  withSandbox(async () => {
    const { ctx, notifications } = recordingCtx();
    const pi = await boot(ctx);
    await pi.commands.get("caveman").handler("ultracave", ctx);
    await pi.emit(
      { type: "turn_end", message: { usage: { input: 10, output: 40, cacheRead: 5 } } },
      ctx,
    );
    await pi.commands.get("caveman").handler("status", ctx);

    assert.equal(pi.sentMessages.length, 0, "status must not send a model-visible message");
    const status = notifications.find((n) => n.msg.includes("turns"));
    assert.ok(status, "status must reach the user through ui.notify");
    assert.ok(status.msg.includes("ultracave"));
    assert.ok(status.msg.includes("1 turns"));
  }),
);

test(
  "pi injection writes a caveman_rules prompt section and returns no message",
  withSandbox(async () => {
    const pi = await boot();
    const ctx = silentCtx();

    // Inactive: nothing injected, no section left behind.
    const offEvent = piTurn();
    const off = await pi.emit(offEvent, ctx);
    assert.equal(off[0], undefined);
    assert.equal(offEvent.systemPromptOptions.sections.caveman_rules, undefined);

    await pi.commands.get("caveman").handler("ultracave", ctx);
    const onEvent = piTurn();
    const activation = await pi.emit(onEvent, ctx);
    assert.equal(activation[0], undefined, "pi must not receive a custom message");
    const injected = onEvent.systemPromptOptions.sections.caveman_rules;
    assert.ok(injected && injected.length > 200, "section carries the full ruleset");
    assert.ok(injected.includes("Ultracave is caveman with the grammar stripped"));
  }),
);

test(
  "injected prompt text never names the active mode",
  withSandbox(async () => {
    const pi = await boot();
    const ctx = silentCtx();

    for (const mode of ["caveman", "ultracave", "megacave"]) {
      await pi.commands.get("caveman").handler(mode, ctx);
      const event = piTurn();
      await pi.emit(event, ctx);
      const injected = event.systemPromptOptions.sections.caveman_rules;
      assert.ok(injected, `${mode}: section must be set`);
      assert.ok(!/CAVEMAN MODE ACTIVE/i.test(injected), `${mode}: no activation banner`);
      assert.ok(!injected.includes(`mode: ${mode}`), `${mode}: no mode label`);
    }
  }),
);

test(
  "pi keeps the full ruleset in the section on every turn",
  withSandbox(async () => {
    const pi = await boot();
    const ctx = silentCtx();
    await pi.commands.get("caveman").handler("ultracave", ctx);

    // The first turn after activation carries the whole skill.
    const first = piTurn();
    await pi.emit(first, ctx);
    const activation = first.systemPromptOptions.sections.caveman_rules;
    assert.ok(activation.includes("Ultracave is caveman with the grammar stripped"));

    // Later turns must re-write the identical text. pi replays this section
    // from the transcript and diffs it per run: a shorter reminder would land
    // as a *changed* section and silently truncate the ruleset.
    const second = piTurn();
    await pi.emit(second, ctx);
    assert.equal(
      second.systemPromptOptions.sections.caveman_rules,
      activation,
      "later turns must not shrink the section",
    );

    // Reinforcement off must not change that either: it is an omp-only knob.
    process.env.CAVEMAN_REINFORCE = "0";
    const third = piTurn();
    await pi.emit(third, ctx);
    assert.equal(third.systemPromptOptions.sections.caveman_rules, activation);
  }),
);

test(
  "oh-my-pi fallback appends the ruleset to the per-turn system prompt",
  withSandbox(async () => {
    const pi = await boot();
    const ctx = silentCtx();
    assert.equal((await pi.emit(ompTurn(), ctx))[0], undefined, "inactive: no override");

    await pi.commands.get("caveman").handler("megacave", ctx);
    const activation = (await pi.emit(ompTurn(), ctx))[0].systemPrompt;
    assert.ok(Array.isArray(activation), "oh-my-pi takes a system prompt block array");
    assert.equal(activation[0], "<preamble/>", "base prompt block is preserved verbatim");
    assert.ok(activation.at(-1).includes("Telegram mode"), "ruleset appended as a block");

    // Every later turn must keep carrying it: omp's override lasts one turn.
    const next = (await pi.emit(ompTurn(), ctx))[0].systemPrompt;
    assert.ok(next.at(-1).includes("Telegram mode. Max compression"));
  }),
);

test(
  "reasoning tokens are tracked from both host usage shapes",
  withSandbox(async () => {
    const { ctx, notifications } = recordingCtx();
    const pi = await boot(ctx);
    await pi.commands.get("caveman").handler("ultracave", ctx);

    // pi reports `reasoning`; oh-my-pi reports `reasoningTokens`.
    await pi.emit(
      { type: "turn_end", message: { usage: { input: 10, output: 40, cacheRead: 5, reasoning: 12 } } },
      ctx,
    );
    await pi.emit(
      { type: "turn_end", message: { usage: { input: 10, output: 60, cacheRead: 5, reasoningTokens: 18 } } },
      ctx,
    );

    notifications.length = 0;
    await pi.commands.get("caveman").handler("status", ctx);
    const status = notifications[0].msg;
    assert.ok(status.includes("30 of that reasoning"), `reasoning total missing: ${status}`);
    assert.ok(status.includes("30% of output"), `reasoning share missing: ${status}`);
  }),
);

test(
  "status omits the reasoning row when the provider reports none",
  withSandbox(async () => {
    const { ctx, notifications } = recordingCtx();
    const pi = await boot(ctx);
    await pi.emit(
      { type: "turn_end", message: { usage: { input: 10, output: 40, cacheRead: 5 } } },
      ctx,
    );
    notifications.length = 0;
    await pi.commands.get("caveman").handler("status", ctx);
    assert.ok(!notifications[0].msg.includes("reasoning"));
  }),
);

test(
  "session stats survive continuation starts and reset on fresh starts",
  withSandbox(async () => {
    const { ctx, notifications } = recordingCtx();
    const pi = await boot(ctx);

    const addTurn = () =>
      pi.emit(
        { type: "turn_end", message: { usage: { input: 10, output: 40, cacheRead: 5 } } },
        ctx,
      );
    const turnsShown = async () => {
      notifications.length = 0;
      await pi.commands.get("caveman").handler("status", ctx);
      const match = / (\d+) turns/.exec(notifications[0].msg);
      return Number(match[1]);
    };

    await addTurn();
    assert.equal(await turnsShown(), 1);

    // pi continuation reasons keep the session state
    await pi.emit({ type: "session_start", reason: "reload" }, ctx);
    assert.equal(await turnsShown(), 1);
    await pi.emit({ type: "session_start", reason: "fork" }, ctx);
    assert.equal(await turnsShown(), 1);
    await pi.emit({ type: "session_start", reason: "resume" }, ctx);
    assert.equal(await turnsShown(), 1);

    // oh-my-pi reports mid-process switches as session_switch
    await pi.emit({ type: "session_switch", reason: "resume" }, ctx);
    assert.equal(await turnsShown(), 1);

    // a host that reports a context clear starts a fresh accounting
    await pi.emit({ type: "session_clear" }, ctx);
    assert.equal(await turnsShown(), 0);

    // fresh sessions reset
    await pi.emit({ type: "session_start", reason: "startup" }, ctx);
    assert.equal(await turnsShown(), 0);
    await addTurn();
    await pi.emit({ type: "session_switch", reason: "new" }, ctx);
    assert.equal(await turnsShown(), 0);
  }),
);

test(
  "subagent factories do not share session state",
  withSandbox(async () => {
    const parentCtx = silentCtx();
    const parent = await boot(parentCtx);
    await parent.emit(
      { type: "turn_end", message: { usage: { input: 10, output: 40, cacheRead: 5 } } },
      parentCtx,
    );

    // A child session binds the imported factory again, as oh-my-pi does.
    const childState = recordingCtx();
    const child = await boot(childState.ctx);
    await child.commands.get("caveman").handler("status", childState.ctx);
    const childStatus = childState.notifications.find((n) => / turns/.test(n.msg));
    assert.match(childStatus.msg, / 0 turns/, "child starts clean");

    // The child turning caveman off must not touch the parent's session.
    await child.commands.get("caveman").handler("off", childState.ctx);
    const parentStatus = recordingCtx();
    await parent.commands.get("caveman").handler("status", parentStatus.ctx);
    const parentTurnLine = parentStatus.notifications.find((n) => / turns/.test(n.msg));
    assert.match(parentTurnLine.msg, / 1 turns/, "parent keeps its own stats");
  }),
);
