import { isIconName, type IconName } from "./icons.ts";

export interface Command {
  id: string;
  name: string;
  /** One line of PowerShell. */
  command: string;
  description: string;
  /** A category id, or one of the two groups below. */
  category: string;
  icon: IconName;
}

/** Shown at the end of the sidebar when it has commands. */
export const UNCATEGORIZED = "uncategorized";
/** For commands that are not in the sidebar at all. */
export const TOOLBAR_ONLY = "toolbar-only";

export const limits = { name: 40, command: 1000, description: 200 };

function builtIn(
  category: string,
  name: string,
  command: string,
  icon: IconName,
  description: string,
): Command {
  return { id: `default:${category}:${command}`, name, command, description, category, icon };
}

/** Commands are shown in list order within each category. */
export const defaultCommands: readonly Command[] = [
  builtIn("ai", "Claude", "claude", "Sparkles", "Start a new Claude Code session here."),
  builtIn("ai", "Continue session", "claude --continue", "CirclePlay", "Continue the most recent Claude Code session in this folder."),
  builtIn("ai", "Resume session", "claude --resume", "History", "Choose an earlier Claude Code session to resume."),
  builtIn("ai", "Claude help", "claude --help", "CircleQuestionMark", "List the Claude Code options."),
  builtIn("git", "Status", "git status", "ListChecks", "Show changed, staged and untracked files."),
  builtIn("git", "Diff", "git diff", "FileDiff", "Show changes that are not staged yet."),
  builtIn("git", "Recent commits", "git log -5", "GitCommitHorizontal", "Show the last five commits."),
  builtIn("git", "Branches", "git branch", "GitBranch", "List local branches."),
  builtIn("git", "Pull", "git pull", "Download", "Fetch and merge changes from the remote."),
  builtIn("git", "Fetch", "git fetch", "CloudDownload", "Download remote changes without merging them."),
  builtIn("tools", "Print folder", "pwd", "MapPin", "Show the current folder."),
  builtIn("tools", "List files", "Get-ChildItem", "FolderTree", "List the files and folders here."),
  builtIn("tools", "Get location", "Get-Location", "Folder", "Show the current location as a PowerShell object."),
  builtIn("tools", "Clear screen", "Clear-Host", "Eraser", "Clear the terminal screen."),
];

export type CommandErrors = Partial<Record<"name" | "command" | "description", string>>;

/** Explains what is wrong with a name, if anything. */
export function validateName(name: string): string | undefined {
  if (!name.trim()) return "Enter a name.";
  if (name.length > limits.name) return `Use ${limits.name} characters or fewer.`;
  if (CONTROL_CHARACTER.test(name)) return SINGLE_LINE;
}

const SINGLE_LINE = "Use a single line without tabs or control characters.";

/** A line break would run part of a command early; other controls act as keys. */
const CONTROL_CHARACTER = /[\p{Cc}\u2028\u2029]/u;

export function validateCommand(command: Command): CommandErrors {
  const errors: CommandErrors = {};
  const name = validateName(command.name);
  if (name) errors.name = name;
  if (!command.command.trim()) errors.command = "Enter a command.";
  for (const field of ["command", "description"] as const) {
    if (command[field].length > limits[field]) {
      errors[field] = `Use ${limits[field]} characters or fewer.`;
    } else if (CONTROL_CHARACTER.test(command[field])) {
      errors[field] = SINGLE_LINE;
    }
  }
  return errors;
}

/** Reads a command from a settings file. Returns undefined if it is not valid. */
export function parseCommand(value: unknown): Command | undefined {
  if (typeof value !== "object" || value === null) return;
  const { id, name, command, description = "", category, icon } = value as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !id ||
    typeof name !== "string" ||
    typeof command !== "string" ||
    typeof description !== "string" ||
    typeof category !== "string" ||
    !isIconName(icon)
  ) {
    return;
  }
  const parsed: Command = { id, name, command, description, category, icon };
  return Object.keys(validateCommand(parsed)).length === 0 ? parsed : undefined;
}

export function searchCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((item) => {
    const text = `${item.name} ${item.command} ${item.description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

const RISKY = [
  // Commands that delete, stop or run hidden code, at the start of a statement.
  /(?:^|[;|&({])\s*(?:remove-\w+|ri|rm|rmdir|rd|del|erase|clear-(?:content|disk|item|recyclebin)|clc|format(?:-volume)?(?:\.com)?|stop-(?:process|computer|service)|spps|kill|taskkill|restart-computer|shutdown|diskpart|invoke-expression|iex|cmd(?:\.exe)?\s+\/[ck])(?=$|[\s;|&)}])/i,
  // Git commands that can lose work.
  /\bgit\s[^;|&]*?\b(?:clean|restore|rebase|filter-branch|reset\s[^;|&]*--hard|checkout\s+(?:\.|--\s)|stash\s+(?:drop|clear)|push\b[^;|&]*(?:--force|--delete|--mirror|\s-f\b|\s\+))/,
  /\bgit\s+branch\s[^;|&]*(?:-D\b|--delete)/,
  /--dangerously-/i,
];

/** Spots common destructive commands. It is a safety net, not a guarantee. */
export function isRisky(command: string): boolean {
  return RISKY.some((pattern) => pattern.test(command));
}

/** PowerShell also treats curly quotes as quotes, so they are doubled too. */
export function changeFolderCommand(folder: string): string {
  return `Set-Location -LiteralPath '${folder.replace(/['\u2018-\u201b]/g, "$&$&")}'`;
}
