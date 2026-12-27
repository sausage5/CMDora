import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeFolderCommand, defaultCommands, isRisky, parseCommand, searchCommands, validateCommand, type Command,
} from "./commands.ts";

const make = (changes: Partial<Command> = {}): Command => ({
  id: "x", name: "Build", command: "npm run build", description: "", category: "custom",
  icon: "Hammer", ...changes,
});

test("default commands are valid, unique and not risky", () => {
  assert.equal(new Set(defaultCommands.map(({ id }) => id)).size, 14);
  for (const item of defaultCommands) {
    assert.deepEqual(parseCommand(item), item);
    assert.ok(item.description);
    assert.equal(isRisky(item.command), false, item.command);
  }
});

test("rejects invalid fields", () => {
  assert.deepEqual(Object.keys(validateCommand(make({ name: " ", command: "" }))), ["name", "command"]);
  for (const command of ["a\nb", "a\rb", "a\x03", "a\x1b[A", "a\tb", "a\u2028b", "x".repeat(1001)]) {
    assert.ok(validateCommand(make({ command })).command, JSON.stringify(command));
  }
  assert.deepEqual(validateCommand(make({ name: "بناء 中文", command: "echo 'é'" })), {});
});

test("accepts only known icons from a file", () => {
  for (const icon of ["<svg onload=alert(1)>", "toString", "__proto__", "constructor", 5, null]) {
    assert.equal(parseCommand({ ...make(), icon }), undefined, String(icon));
  }
  assert.equal(parseCommand(null), undefined);
  assert.equal("extra" in (parseCommand({ ...make(), extra: 1 }) ?? {}), false);
});

test("search matches every word in any field", () => {
  assert.deepEqual(searchCommands([...defaultCommands], "COMMITS five").map((c) => c.command), ["git log -5"]);
});

test("recognises common destructive commands", () => {
  for (const command of [
    "Remove-Item x", "rm -r x", "cd x; del *", "ls | ri", "git reset --hard", "git push -f",
    "git push origin --force", "git clean -fd", "git checkout -- .", "git branch -D x", "git -C a restore .",
    "Stop-Computer", "iex $x", "cmd /c del x", "claude --dangerously-skip-permissions",
  ]) assert.equal(isRisky(command), true, command);
  for (const command of [
    "git log --format=%h", "npm run format", "git reset HEAD~1", "git push", "echo rm", "ls ./rm",
    "git checkout main", "git diff --stat", "cargo clean-cache", "dotnet format",
  ]) assert.equal(isRisky(command), false, command);
});

test("quotes folders so that no part of the name can run", () => {
  assert.equal(changeFolderCommand("C:\\it's"), "Set-Location -LiteralPath 'C:\\it''s'");
  assert.equal(changeFolderCommand("C:\\a\u2019; x"), "Set-Location -LiteralPath 'C:\\a\u2019\u2019; x'");
});
