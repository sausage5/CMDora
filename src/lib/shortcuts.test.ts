import assert from "node:assert/strict";
import { test } from "node:test";
import { clipboardShortcut } from "./shortcuts.ts";

const press = (keyCode: number, modifiers: Partial<KeyboardEvent> = {}) =>
  clipboardShortcut({
    type: "keydown",
    keyCode,
    ctrlKey: true,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...modifiers,
  });

test("recognises only the clipboard shortcuts", () => {
  assert.equal(press(67), "copy-or-interrupt");
  assert.equal(press(67, { shiftKey: true }), "copy");
  assert.equal(press(86), "paste");
  assert.equal(press(86, { shiftKey: true }), "paste");
});

test("leaves every other key to the terminal", () => {
  assert.equal(press(68), undefined);
  assert.equal(press(67, { ctrlKey: false }), undefined);
  assert.equal(press(67, { altKey: true }), undefined); // AltGr on some layouts
  assert.equal(press(67, { type: "keyup" }), undefined);
});
