import {
  defaultCommands, TOOLBAR_ONLY, UNCATEGORIZED, validateName, type Command,
} from "./commands.ts";
import { isIconName, type IconName } from "./icons.ts";

export interface Category {
  id: string;
  name: string;
  icon: IconName;
  collapsed: boolean;
}

/** CMDora features that can be placed on the toolbar. */
export const actions = {
  claude: { name: "Claude", icon: "Sparkles", description: "Start Claude Code in the terminal." },
  "claude-continue": { name: "Continue Claude", icon: "CirclePlay", description: "Continue the most recent Claude Code session in this folder." },
  "choose-folder": { name: "Project folder", icon: "Folder", description: "Switch the terminal to another folder." },
  "open-folder": { name: "Open folder", icon: "FolderOpen", description: "Open the terminal's current folder in Explorer." },
  "copy-selection": { name: "Copy selection", icon: "Scissors", description: "Copy the selected text." },
  "copy-output": { name: "Copy last output", icon: "Clipboard", description: "Copy the last command's output." },
  "copy-all": { name: "Copy all", icon: "Files", description: "Copy everything in the terminal." },
  clear: { name: "Clear terminal", icon: "Eraser", description: "Clear the screen and scrollback." },
  "manage-commands": { name: "Manage commands", icon: "ListChecks", description: "Edit the sidebar's commands and categories." },
} as const satisfies Record<string, { name: string; icon: IconName; description: string }>;

export type ActionId = keyof typeof actions;
export const actionIds = Object.keys(actions) as ActionId[];

interface Labelled {
  id: string;
  name: string;
  icon: IconName;
}

export type PathItem = Labelled & { type: "folder" | "file"; path: string };
export type ActionItem = Labelled & { type: "action"; action: ActionId };
/** Points at a command, so the toolbar and sidebar share one definition. */
export interface CommandItem {
  id: string;
  type: "command";
  commandId: string;
}
export type ToolbarItem = PathItem | ActionItem | CommandItem;

/** What the user arranges. Every list is in display order. */
export interface Workspace {
  categories: Category[];
  commands: Command[];
  toolbar: ToolbarItem[];
}

export const defaultCategories: readonly Category[] = [
  { id: "ai", name: "AI Commands", icon: "Sparkles", collapsed: false },
  { id: "git", name: "Git Commands", icon: "GitBranch", collapsed: false },
  { id: "tools", name: "Terminal Tools", icon: "Wrench", collapsed: false },
  { id: "custom", name: "Custom Commands", icon: "SquareTerminal", collapsed: false },
];

export function newActionItem(action: ActionId, id: string = crypto.randomUUID()): ActionItem {
  const { name, icon } = actions[action];
  return { id, type: "action", action, name, icon };
}

export const defaultToolbar: readonly ToolbarItem[] = [
  newActionItem("choose-folder", "default:choose-folder"),
  newActionItem("claude", "default:claude"),
];

export const defaultWorkspace = (): Workspace => ({
  categories: [...defaultCategories],
  commands: [...defaultCommands],
  toolbar: [...defaultToolbar],
});

// Reading saved data

type Fields = Record<string, unknown>;

const asFields = (value: unknown): Fields | undefined =>
  typeof value === "object" && value !== null ? (value as Fields) : undefined;

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

export function parseCategory(value: unknown): Category | undefined {
  const { id, name, icon, collapsed = false } = asFields(value) ?? {};
  if (!isText(id) || id === UNCATEGORIZED || id === TOOLBAR_ONLY) return;
  if (!isText(name) || validateName(name) || !isIconName(icon)) return;
  if (typeof collapsed !== "boolean") return;
  return { id, name, icon, collapsed };
}

export function parseToolbarItem(value: unknown): ToolbarItem | undefined {
  const { id, type, name, icon, path, action, commandId } = asFields(value) ?? {};
  if (!isText(id)) return;
  if (type === "command") return isText(commandId) ? { id, type, commandId } : undefined;
  if (!isText(name) || validateName(name) || !isIconName(icon)) return;
  if (type === "folder" || type === "file") {
    return isText(path) ? { id, type, name, icon, path } : undefined;
  }
  const known = actionIds.find((item) => item === action);
  if (type === "action" && known) return { id, type, action: known, name, icon };
}

/** Repairs links between lists. Returns the same object if nothing was wrong. */
export function repairLinks(workspace: Workspace): Workspace {
  const { categories, commands, toolbar } = workspace;
  const groups = new Set([...categories.map(({ id }) => id), UNCATEGORIZED, TOOLBAR_ONLY]);
  const commandIds = new Set(commands.map(({ id }) => id));
  const onToolbar = new Set<string>();
  const keptItems = toolbar.filter((item) => {
    if (item.type !== "command") return true;
    if (!commandIds.has(item.commandId) || onToolbar.has(item.commandId)) return false;
    onToolbar.add(item.commandId);
    return true;
  });
  // A command must stay reachable from the sidebar or the toolbar.
  const isLost = ({ id, category }: Command) =>
    !groups.has(category) || (category === TOOLBAR_ONLY && !onToolbar.has(id));
  if (keptItems.length === toolbar.length && !commands.some(isLost)) return workspace;
  return {
    categories,
    commands: commands.map((item) => (isLost(item) ? { ...item, category: UNCATEGORIZED } : item)),
    toolbar: keptItems,
  };
}

// Changing the order

/** Moves an item next to another one in the same list. */
export function placeBeside<T extends { id: string }>(
  list: T[],
  id: string,
  targetId: string,
  after: boolean,
): T[] {
  const item = list.find((entry) => entry.id === id);
  if (!item || id === targetId) return list;
  const rest = list.filter((entry) => entry !== item);
  const target = rest.findIndex((entry) => entry.id === targetId);
  if (target < 0) return list;
  return rest.toSpliced(after ? target + 1 : target, 0, item);
}

/** Moves an item one place, for keyboard use. */
export function step<T extends { id: string }>(list: T[], id: string, by: -1 | 1): T[] {
  const neighbour = list[list.findIndex((entry) => entry.id === id) + by];
  return neighbour ? placeBeside(list, id, neighbour.id, by > 0) : list;
}

/** Like `step`, but skips commands that belong to other categories. */
export function stepCommand(commands: Command[], id: string, by: -1 | 1): Command[] {
  const category = commands.find((item) => item.id === id)?.category;
  const group = commands.filter((item) => item.category === category);
  const neighbour = group[group.findIndex((item) => item.id === id) + by];
  return neighbour ? placeBeside(commands, id, neighbour.id, by > 0) : commands;
}

/** Moves a command next to another one and into that command's category. */
export function placeCommand(
  commands: Command[],
  id: string,
  targetId: string,
  after: boolean,
): Command[] {
  const target = commands.find((item) => item.id === targetId);
  if (!target) return commands;
  return placeBeside(commands, id, targetId, after).map((item) =>
    item.id === id && item.category !== target.category
      ? { ...item, category: target.category }
      : item,
  );
}

/** Moves a command to the end of a category. */
export function moveToCategory(commands: Command[], id: string, category: string): Command[] {
  const command = commands.find((item) => item.id === id);
  if (!command) return commands;
  return [...commands.filter((item) => item !== command), { ...command, category }];
}

// Adding and removing

/** Adds or updates a command, and puts it on or takes it off the toolbar. */
export function saveCommand(workspace: Workspace, command: Command, onToolbar: boolean): Workspace {
  const { categories, commands, toolbar } = workspace;
  const exists = commands.some(({ id }) => id === command.id);
  const show = onToolbar || command.category === TOOLBAR_ONLY;
  const isShown = isOnToolbar(workspace, command.id);
  let items = toolbar;
  if (show && !isShown) {
    items = [...toolbar, { id: crypto.randomUUID(), type: "command", commandId: command.id }];
  } else if (!show && isShown) {
    items = toolbar.filter((item) => item.type !== "command" || item.commandId !== command.id);
  }
  return {
    categories,
    commands: exists
      ? commands.map((item) => (item.id === command.id ? command : item))
      : [...commands, command],
    toolbar: items,
  };
}

export function isOnToolbar({ toolbar }: Workspace, commandId: string): boolean {
  return toolbar.some((item) => item.type === "command" && item.commandId === commandId);
}

export function deleteCommands(workspace: Workspace, ids: string[]): Workspace {
  return {
    ...workspace,
    commands: workspace.commands.filter(({ id }) => !ids.includes(id)),
    toolbar: workspace.toolbar.filter(
      (item) => item.type !== "command" || !ids.includes(item.commandId),
    ),
  };
}

export function saveToolbarItem(workspace: Workspace, item: ToolbarItem): Workspace {
  const exists = workspace.toolbar.some(({ id }) => id === item.id);
  return {
    ...workspace,
    toolbar: exists
      ? workspace.toolbar.map((entry) => (entry.id === item.id ? item : entry))
      : [...workspace.toolbar, item],
  };
}

/** The command that would be left with no place if this item were removed. */
export function onlyCommandOf(workspace: Workspace, item: ToolbarItem): Command | undefined {
  if (item.type !== "command") return;
  return workspace.commands.find(
    ({ id, category }) => id === item.commandId && category === TOOLBAR_ONLY,
  );
}

export function removeToolbarItem(workspace: Workspace, item: ToolbarItem): Workspace {
  const command = onlyCommandOf(workspace, item);
  if (command) return deleteCommands(workspace, [command.id]);
  return { ...workspace, toolbar: workspace.toolbar.filter(({ id }) => id !== item.id) };
}

export function saveCategory(categories: Category[], category: Category): Category[] {
  return categories.some(({ id }) => id === category.id)
    ? categories.map((item) => (item.id === category.id ? category : item))
    : [...categories, category];
}

/** Deletes a category. Its commands move to `moveTo`, or are deleted if null. */
export function deleteCategory(workspace: Workspace, id: string, moveTo: string | null): Workspace {
  const inside = workspace.commands.filter(({ category }) => category === id);
  const next =
    moveTo === null
      ? deleteCommands(workspace, inside.map((item) => item.id))
      : {
          ...workspace,
          commands: [
            ...workspace.commands.filter(({ category }) => category !== id),
            ...inside.map((item) => ({ ...item, category: moveTo })),
          ],
        };
  return { ...next, categories: next.categories.filter((item) => item.id !== id) };
}

/**
 * Brings back the original commands, and any category they need. Added commands,
 * other categories and the toolbar are kept.
 */
export function restoreDefaults({ categories, commands, toolbar }: Workspace): Workspace {
  const originals = new Set(defaultCommands.map(({ id }) => id));
  const needed = new Set(defaultCommands.map(({ category }) => category));
  const missing = defaultCategories.filter(
    ({ id }) => needed.has(id) && !categories.some((item) => item.id === id),
  );
  return {
    categories: [...categories, ...missing],
    commands: [...defaultCommands, ...commands.filter(({ id }) => !originals.has(id))],
    toolbar,
  };
}

// Files

/** Opening one of these runs it, so CMDora asks first. */
const PROGRAM =
  /\.(?:exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|msix|appx|scr|pif|cpl|hta|jar|py|pyw|reg|lnk|url|application|gadget|inf|msc)[. ]*$/i;

export function isProgram(path: string): boolean {
  return PROGRAM.test(path);
}

/** The last part of a path, or the whole path for a drive such as C:\ */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return (parts.length > 1 && parts.at(-1)) || path;
}
