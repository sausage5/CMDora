import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultCommands, TOOLBAR_ONLY, UNCATEGORIZED, type Command } from "./commands.ts";
import {
  actionIds, baseName, defaultCategories, defaultWorkspace, deleteCategory, isOnToolbar, isProgram,
  moveToCategory, newActionItem, parseToolbarItem, placeBeside, placeCommand, removeToolbarItem,
  repairLinks, restoreDefaults, saveCommand, step, stepCommand, type Workspace,
} from "./workspace.ts";

const make = (id: string, category = "x"): Command => ({
  id, name: id, command: id, description: "", category, icon: "Star",
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id).join("");
const groups = (list: Command[]) => list.map(({ id, category }) => id + category).join(" ");
const list = [make("a"), make("b", "y"), make("c"), make("d")];

test("items can be placed and stepped", () => {
  assert.equal(ids(placeBeside(list, "a", "d", true)), "bcda");
  assert.equal(ids(placeBeside(list, "d", "a", false)), "dabc");
  assert.equal(placeBeside(list, "a", "a", true), list);
  assert.equal(placeBeside(list, "a", "gone", true), list);
  assert.equal(ids(step(list, "a", 1)), "bacd");
  assert.equal(step(list, "a", -1), list);
  assert.equal(step(list, "d", 1), list);
});

test("commands move within and between categories", () => {
  assert.equal(ids(stepCommand(list, "a", 1)), "bcad");
  assert.equal(stepCommand(list, "b", 1), list);
  assert.equal(groups(placeCommand(list, "d", "b", false)), "ax dy by cx");
  assert.equal(groups(moveToCategory(list, "a", "z")), "by cx dx az");
});

test("a command is shared by the sidebar and toolbar", () => {
  let ws: Workspace = { categories: [], commands: [], toolbar: [] };
  ws = saveCommand(ws, make("a"), true);
  ws = saveCommand(ws, { ...make("a"), name: "Renamed" }, true);
  assert.equal(ws.commands.length, 1);
  assert.equal(ws.toolbar.length, 1);
  assert.equal(isOnToolbar(ws, "a"), true);
  // Removing the item keeps a command that is also in the sidebar.
  const [item] = ws.toolbar;
  assert.ok(item);
  assert.equal(ids(removeToolbarItem(ws, item).commands), "a");
  assert.equal(saveCommand(ws, make("a"), false).toolbar.length, 0);
  // A command that is only on the toolbar goes with its item.
  ws = saveCommand(ws, make("a", TOOLBAR_ONLY), false);
  assert.equal(ws.toolbar.length, 1);
  assert.deepEqual(removeToolbarItem(ws, item), { categories: [], commands: [], toolbar: [] });
});

test("deleting a category moves or deletes its commands as asked", () => {
  const ws = saveCommand(
    { categories: [{ id: "x", name: "X", icon: "Star", collapsed: false }], commands: list, toolbar: [] },
    make("a"),
    true,
  );
  assert.equal(groups(deleteCategory(ws, "x", "y").commands), "by ay cy dy");
  assert.equal(groups(deleteCategory(ws, "x", UNCATEGORIZED).commands).split(UNCATEGORIZED).length, 4);
  const deleted = deleteCategory(ws, "x", null);
  assert.equal(groups(deleted.commands), "by");
  assert.deepEqual([deleted.categories, deleted.toolbar], [[], []]);
});

test("restoring defaults brings back commands and the categories they need", () => {
  const own = make("own", "mine");
  const mine = { id: "mine", name: "Mine", icon: "Star", collapsed: false } as const;
  const renamed = { ...defaultCategories[0]!, name: "Robots" };
  const ws = restoreDefaults({ categories: [mine, renamed], commands: [own], toolbar: [] });
  assert.deepEqual(ws.commands, [...defaultCommands, own]);
  assert.deepEqual(ws.categories.map(({ name }) => name), ["Mine", "Robots", "Git Commands", "Terminal Tools"]);
  assert.equal(repairLinks(ws), ws);
});

test("a toolbar-only command that is not on the toolbar is made reachable", () => {
  const ws = repairLinks({ categories: [], commands: [make("a", TOOLBAR_ONLY)], toolbar: [] });
  assert.equal(ws.commands[0]?.category, UNCATEGORIZED);
});

test("built-in actions and defaults are valid", () => {
  for (const action of actionIds) {
    const item = newActionItem(action);
    assert.deepEqual(parseToolbarItem(item), item);
  }
  const ws = defaultWorkspace();
  assert.equal(repairLinks(ws), ws);
});

test("programs are told apart from documents", () => {
  for (const path of ["C:\\a.exe", "C:\\a.BAT", "C:\\a.pdf.ps1", "C:\\a.lnk", "C:\\a.exe."]) {
    assert.equal(isProgram(path), true, path);
  }
  for (const path of ["C:\\a.txt", "C:\\exe", "C:\\a.exe.txt", "C:\\a.json"]) {
    assert.equal(isProgram(path), false, path);
  }
  assert.equal(baseName("C:\\a\\é 中\\"), "é 中");
  assert.equal(baseName("C:\\"), "C:\\");
});
