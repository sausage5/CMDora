import assert from "node:assert/strict";
import { test } from "node:test";
import unicode11 from "@xterm/addon-unicode11";
import xterm from "@xterm/xterm";
import { readAll, trackCommandOutput } from "./bufferText.ts";

const START = "\x1b]133;C\x07";
const END = "\x1b]133;D\x07";

function open(options = {}) {
  const term = new xterm.Terminal({ cols: 20, rows: 5, allowProposedApi: true, ...options });
  term.loadAddon(new unicode11.Unicode11Addon());
  term.unicode.activeVersion = "11";
  const output = trackCommandOutput(term);
  const write = (text: string) => new Promise<void>((done) => term.write(text, done));
  return { term, output, write };
}

test("copies only the last finished command, without colours", async () => {
  const { output, write } = open();
  assert.deepEqual(output.read(), { state: "none" });
  await write(`PS> one\r\n${START}first\r\n${END}PS> two\r\n`);
  await write(`${START}\x1b[31mred\x1b[0m\r\n\r\nend  \r\n${END}PS> three\r\n${START}running`);
  assert.deepEqual(output.read(), { state: "found", text: "red\r\n\r\nend", truncated: false });
});

test("keeps Unicode and joins wrapped lines", async () => {
  const { term, output, write } = open({ cols: 7 });
  const text = "é中文字符😀 مرحبا ünï";
  await write(`${START}${text}\r\n${END}`);
  assert.deepEqual(output.read(), { state: "found", text, truncated: false });
  assert.equal(readAll(term.buffer.active), text);
});

test("drops the space ConPTY adds when a wide character does not fit", async () => {
  const { output, write } = open({ cols: 7 });
  await write(`${START}中文字 符😀\r\n${END}`);
  assert.deepEqual(output.read(), { state: "found", text: "中文字符😀", truncated: false });
  // ConPTY counts an emoji as two columns, so the space is at the row's end.
  await write(`${START}😀😀文 字\r\n${END}`);
  assert.deepEqual(output.read(), { state: "found", text: "😀😀文字", truncated: false });
  await write(`${START}abcdef 中\r\n${END}`);
  assert.deepEqual(output.read(), { state: "found", text: "abcdef 中", truncated: false });
});

test("handles output that does not end with a new line", async () => {
  const { output, write } = open();
  await write(`${START}abc${END}PS> `);
  assert.deepEqual(output.read(), { state: "found", text: "abc", truncated: false });
});

test("starts after a clear made by the command itself", async () => {
  for (const history of [0, 30]) {
    const { output, write } = open();
    await write(`${"old\r\n".repeat(history)}${START}gone\r\n\x1b[H\x1b[2Jkept\r\n${END}PS> `);
    assert.deepEqual(output.read(), { state: "found", text: "kept", truncated: false });

    // What ConPTY sends for `cls`: it erases line by line, then the scrollback.
    const conpty = open();
    const erase = `\x1b[H${Array(5).fill("\x1b[K").join("\r\n")}\x1b[H\x1b[3J`;
    await conpty.write(`${"old\r\n".repeat(history)}PS> x\r\n${START}${erase}a\r\nb\r\nc\r\n${END}PS> `);
    const expected = { state: "found", text: "a\r\nb\r\nc", truncated: false };
    assert.deepEqual(conpty.output.read(), expected);
  }
});

test("reports empty, cleared and partly scrolled-away output", async () => {
  const empty = open();
  await empty.write(`PS> x\r\n${START}${END}PS> `);
  assert.deepEqual(empty.output.read(), { state: "found", text: "", truncated: false });

  const cleared = open();
  await cleared.write(`${START}a\r\nb\r\n${END}`);
  await cleared.write("\x1b[H\x1b[2J");
  assert.deepEqual(cleared.output.read(), { state: "cleared" });

  const long = open({ scrollback: 5 });
  const lines = Array.from({ length: 50 }, (_, i) => `line ${i}`);
  await long.write(`${START}${lines.join("\r\n")}\r\n${END}PS> `);
  const result = long.output.read();
  assert.ok(result.state === "found" && result.truncated);
  assert.ok(result.text.endsWith("line 49") && !result.text.includes("line 0\r"));
});
