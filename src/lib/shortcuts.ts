export type ShortcutAction = "copy" | "copy-or-interrupt" | "paste";

type KeyPress = Pick<
  KeyboardEvent,
  "type" | "keyCode" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey"
>;

const KEY_C = 67;
const KEY_V = 86;

/**
 * Finds the clipboard shortcut for a key press, if it is one. `keyCode` is used
 * because, unlike `key`, it still means C and V on Arabic and other non-Latin
 * keyboard layouts. xterm.js relies on it for the same reason.
 */
export function clipboardShortcut(event: KeyPress): ShortcutAction | undefined {
  if (event.type !== "keydown" || !event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.keyCode === KEY_V) return "paste";
  if (event.keyCode === KEY_C) return event.shiftKey ? "copy" : "copy-or-interrupt";
}
