import assert from "node:assert/strict";
import { test } from "node:test";
import type { Command } from "./bufferText.ts";
import { type ClaudeReply, isBlocked, latestResponse, readTitle, trackSubmissions } from "./claudeReply.ts";

// Claude confirmed the prompt at 500 and reported its response at 1000. Copied at 5000.
const NOW = 5000;
const reply = (state: ClaudeReply["state"], rest: Partial<ClaudeReply> = {}): ClaudeReply => ({
  state, age: NOW - 1000, ended: false, text: "", ...rest,
});
const idle = { busy: false, since: 1030, busyAt: 510 };
const command = (rest: Partial<Command> = {}): Command => ({
  run: 1, claude: true, interactive: true, running: true, startedAt: 0, submittedAt: 490, promptedAt: 490, title: idle, ...rest,
});
const refuse = (answer: ClaudeReply | null, given: Partial<Command>, reason: RegExp, now = NOW) => {
  const result = latestResponse(answer, command(given), now);
  assert.match("notice" in result ? result.notice : assert.fail(`copied ${result.text}`), reason);
};
const copies = (answer: ClaudeReply, given: Partial<Command> = {}) =>
  assert.deepEqual(latestResponse(answer, command(given), NOW), { text: answer.text });

test("returns a finished response unchanged", () => {
  const answer = reply("done", { text: "# é中😀\n\n```\ncode\n```" });
  copies(answer);
  copies(answer, { running: false });
});

test("never returns text for a missing, unfinished or failed response", () => {
  refuse(null, {}, /did not receive/);
  refuse(reply("blocked"), {}, /organization/);
  refuse(reply("idle"), {}, /not responded/);
  refuse(reply("responding"), {}, /not finished/);
  refuse(reply("responding"), { running: false }, /closed before/);
  refuse(reply("interrupted"), {}, /interrupted/);
  refuse(reply("failed"), {}, /error/);
  refuse(reply("done", { text: " \n" }), {}, /no text/);
});

test("answering Claude's questions during a turn does not hide its response", () => {
  const answer = reply("done", { text: "final" });
  // Enter alone, and after Down, Shift+Tab, Ctrl+O, Tab, Right, a digit or an answer.
  for (const keys of [[], ["\x1b[B"], ["\x1b[Z"], ["\x0f"], ["\t"], ["\x1b[C"], ["2"], [..."use tabs"]]) {
    const input = trackSubmissions();
    input.note("hi", 480);
    input.note("\r", 490);
    for (const key of [...keys, "\r"]) input.note(key, 700);
    assert.equal(input.read().submittedAt, 700);
    copies(answer, input.read());
    copies({ ...answer, ended: true }, { ...input.read(), title: undefined });
  }
});

test("an idle title does not confirm a response by itself", () => {
  const answer = reply("done", { text: "not final" });
  // Another hook made Claude go on, and it still works.
  refuse(answer, { title: { busy: true, since: 510, busyAt: 510 } }, /not finished/);
  // It went idle later, so there may be another response that was not reported.
  refuse(answer, { title: { ...idle, since: 1600 } }, /cannot confirm/);
  // The title missed the turn, or is turned off.
  refuse(answer, { title: { ...idle, since: 400 } }, /cannot confirm/);
  refuse(answer, { title: undefined }, /cannot confirm/);
  // Claude's session file settles all of these, but not while Claude works.
  const ended = { ...answer, ended: true };
  copies(ended, { title: { ...idle, since: 1600 } });
  copies(ended, { title: undefined });
  refuse(ended, { title: { busy: true, since: 510, busyAt: 510 } }, /not finished/);
});

test("a turn that was not reported invalidates the older response", () => {
  for (const ended of [false, true]) {
    const old = reply("done", { text: "old", ended });
    // Claude started by itself, such as after a background task.
    refuse(old, { title: { busy: true, since: 2000, busyAt: 2000 } }, /not finished/);
    refuse(old, { title: { busy: false, since: 3000, busyAt: 2000 } }, /worked since/);
    // The user sent a prompt, and the title has not changed or is turned off.
    const prompt = { submittedAt: 1500, promptedAt: 1500 };
    refuse(old, prompt, /since you last pressed Enter/);
    refuse(old, { ...prompt, title: undefined }, /since you last pressed Enter/);
  }
});

test("Enter in a menu after a response counts once Claude had time to react", () => {
  const answer = reply("done", { text: "final" });
  copies(answer, { submittedAt: 1500 });
  refuse(answer, { submittedAt: NOW - 100 }, /since you last pressed Enter/);
  refuse({ ...answer, ended: true }, { submittedAt: 1500, title: undefined }, /since you last pressed Enter/);
});

test("reads Claude Code's title", () => {
  assert.deepEqual(readTitle("✳ Claude Code"), { claude: true, busy: false });
  assert.deepEqual(readTitle("◐ Claude Code"), { claude: true, busy: true });
  assert.deepEqual(readTitle("◑ Fix a bug"), { claude: false, busy: true });
  assert.deepEqual(readTitle("Claude Code"), { claude: true, busy: undefined });
  for (const title of ["claude - VIM", "Claude Code notes.md - VIM", "C:\\Claude Code", "pwsh", ""]) {
    assert.deepEqual(readTitle(title), { claude: false, busy: undefined }, title);
  }
});

test("recognizes an administrator's block, also when it wraps", () => {
  assert.ok(isBlocked("CLAUDE_CODE_PLUGIN_DIRS is disabled by\r\nyour organization's managed settings (x)."));
  assert.ok(!isBlocked("2.1.358 (Claude Code)"));
});

test("tells prompts from menus and from leaving Claude", () => {
  const input = trackSubmissions();
  let now = 0;
  const type = (...keys: string[]) => {
    for (const key of keys) input.note(key, ++now);
    const { submittedAt, promptedAt } = input.read();
    return promptedAt === now ? "prompt" : submittedAt === now ? "enter" : "none";
  };
  assert.equal(type("h", "i", "\r"), "prompt");
  assert.equal(type("/", "e", "x", "i", "t", "\r"), "none");
  assert.equal(type("/", "e", "x", "o", "\x7f", "i", "t", "\r"), "none");
  assert.equal(type("/", "m", "o", "d", "e", "l", "\r"), "prompt");
  // Approving something: Enter alone, or after moving down in the menu.
  assert.equal(type("\r"), "enter");
  assert.equal(type("\x1b[B", "\x1b[B", "\x1b[A", "\r"), "enter");
  // Up at an empty prompt brings back an earlier one.
  assert.equal(type("\x1b[A", "\r"), "prompt");
  assert.equal(type("\x1b[D", "/exit", "\r"), "prompt");
  assert.equal(type("line one\rline two"), "prompt");
  assert.equal(type("\r"), "prompt");
  // A draft with several lines has not been sent.
  assert.equal(type("a", "\x1b\r"), "none");
  assert.equal(type("\x1b[200~one\rtwo\x1b[201~"), "none");
  assert.equal(type("\r"), "prompt");
  // Moving the mouse or switching windows is not typing.
  assert.equal(type("/ex", "\x1b[<35;10;5M", "\x1b[O", "\x1b[I", "\x1b[5;1R", "it", "\r"), "none");
  assert.equal(type("half a prompt", "\x03", "/exit", "\r"), "none");
});
