import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultCommands, UNCATEGORIZED } from "./commands.ts";
import { defaultPreferences, parseConfig, type Config } from "./config.ts";
import { iconLabel, iconNames, searchIcons } from "./icons.ts";
import { defaultCategories, defaultToolbar, defaultWorkspace } from "./workspace.ts";

const custom = {
  id: "1", name: "Build", command: "npm run build", description: "", category: "custom", icon: "Hammer",
} as const;

const full: Config = {
  sidebar: "compact",
  theme: "light",
  confirm: "always",
  projectFolder: "C:\\é中",
  copyClaude: false,
  categories: [{ id: "mine", name: "Größe", icon: "Rocket", collapsed: true }],
  commands: [{ ...custom, category: "mine" }],
  toolbar: [
    { id: "a", type: "command", commandId: "1" },
    { id: "b", type: "folder", name: "Docs", icon: "Folder", path: "C:\\docs" },
    { id: "c", type: "action", action: "clear", name: "Wipe", icon: "Zap" },
  ],
};

test("settings survive a save and load", () => {
  const text = JSON.stringify({ version: 2, ...full });
  assert.deepEqual(parseConfig(text), { config: full, problems: [] });
  assert.deepEqual(parseConfig(`\uFEFF${text}`), { config: full, problems: [] });
});

test("version 1 settings are upgraded without losing anything", () => {
  const edited = { ...defaultCommands[4], name: "My status" };
  const commands = [custom, edited, ...defaultCommands.slice(6)];
  const old = { sidebar: "compact", theme: "light", confirm: "always", projectFolder: "C:\\p", commands };
  const { config, problems } = parseConfig(JSON.stringify(old));
  assert.deepEqual(problems, ["old"]);
  assert.deepEqual(config, {
    ...old, copyClaude: true, categories: defaultCategories, toolbar: defaultToolbar,
  });
});

test("missing settings use defaults, and empty lists are allowed", () => {
  const defaults = { ...defaultPreferences, ...defaultWorkspace() };
  assert.deepEqual(parseConfig('{"version":2}'), { config: defaults, problems: [] });
  const empty = parseConfig('{"version":2,"commands":[],"categories":[],"toolbar":[]}');
  assert.deepEqual(empty.problems, []);
  assert.deepEqual([empty.config.commands, empty.config.categories, empty.config.toolbar], [[], [], []]);
});

test("bad settings are skipped without losing good ones", () => {
  for (const text of ["", "{", "[]", "null", "5"]) {
    assert.deepEqual(parseConfig(text).problems, ["invalid"]);
  }
  assert.deepEqual(parseConfig('{"version":3}').problems, ["invalid"]);
  const { config, problems } = parseConfig(
    JSON.stringify({
      version: 2, sidebar: "huge", theme: "light",
      categories: [{ id: "x", name: "Bad", icon: "<svg onload=alert(1)>" }, ...defaultCategories],
      commands: [custom, custom, { id: 2 }, null, { ...custom, id: "lost", category: "x" }],
      toolbar: [
        { id: "a", type: "command", commandId: "missing" },
        { id: "b", type: "action", action: "constructor", name: "A", icon: "Zap" },
        { id: "c", type: "script", name: "A", icon: "Zap" },
        { id: "d", type: "command", commandId: "1" },
      ],
    }),
  );
  assert.deepEqual(problems, ["invalid"]);
  assert.equal(config.sidebar, "expanded");
  assert.equal(config.theme, "light");
  assert.deepEqual(config.categories, defaultCategories);
  // A command whose category is gone is kept.
  assert.deepEqual(config.commands, [custom, { ...custom, id: "lost", category: UNCATEGORIZED }]);
  assert.deepEqual(config.toolbar.map(({ id }) => id), ["d"]);
});

test("icons can be found by name", () => {
  assert.equal(iconLabel("GitCommitHorizontal"), "Git commit horizontal");
  assert.ok(searchIcons("git").includes("GitBranch"));
  assert.deepEqual(searchIcons("commit git"), ["GitCommitHorizontal"]);
  assert.deepEqual(searchIcons("<script>"), []);
  assert.equal(searchIcons(" ").length, iconNames.length);
});
