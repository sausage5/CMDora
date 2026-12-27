import assert from "node:assert/strict";
import { test } from "node:test";
import xterm from "@xterm/xterm";
import { trackCommandOutput } from "./bufferText.ts";
import { trackPrompt } from "./promptState.ts";

const mark = (name: string) => `\x1b]133;${name}\x07`;
const PROMPT = `${mark("D")}\x1b]9;9;C:\\é中\x07${mark("A")}PS> ${mark("B")}`;

function open() {
  const term = new xterm.Terminal({ cols: 40, rows: 5 });
  const folders: (string | null)[] = [];
  const output = trackCommandOutput(term);
  const prompt = trackPrompt(term, (folder) => folders.push(folder));
  const write = (text: string) => new Promise<void>((done) => term.write(text, done));
  return { prompt, output, folders, write };
}

test("is ready only at an empty prompt", async () => {
  const { prompt, output, folders, write } = open();
  assert.equal(prompt.read(), "starting");
  await write(PROMPT);
  assert.equal(prompt.read(), "ready");
  assert.deepEqual(folders, ["C:\\é中"]);

  prompt.noteInput("g");
  await write("g");
  assert.equal(prompt.read(), "typing");
  prompt.noteInput("\x7f");
  await write("\b \b");
  assert.equal(prompt.read(), "ready");

  prompt.noteInput("ls\r");
  assert.equal(prompt.read(), "busy");
  await write(`ls\r\n${mark("C")}file\r\n`);
  assert.equal(prompt.read(), "busy");
  await write(PROMPT);
  assert.equal(prompt.read(), "ready");
  // Both trackers see the marks.
  assert.deepEqual(output.read(), { state: "found", text: "file", truncated: false });
});

test("text drawn by the prompt itself is not typing", async () => {
  const { prompt, write } = open();
  await write(`${PROMPT}\x1b7\x1b[30G12:00\x1b8`);
  prompt.noteInput("\x1b[I");
  prompt.noteInput("\x1b[1;5R");
  assert.equal(prompt.read(), "ready");
});
