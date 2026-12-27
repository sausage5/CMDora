import { invoke } from "@tauri-apps/api/core";
import { defaultCommands, parseCommand } from "./commands.ts";
import {
  defaultCategories, defaultToolbar, defaultWorkspace, parseCategory, parseToolbarItem, repairLinks,
  type Workspace,
} from "./workspace.ts";

export const sidebarModes = ["expanded", "compact", "hidden"] as const;
export type SidebarMode = (typeof sidebarModes)[number];

export const themes = ["dark", "light"] as const;
export type Theme = (typeof themes)[number];

export const confirmModes = ["risky", "always"] as const;
export type ConfirmMode = (typeof confirmModes)[number];

export interface Preferences {
  sidebar: SidebarMode;
  theme: Theme;
  confirm: ConfirmMode;
  projectFolder: string | null;
  /** Whether Copy output copies Claude Code's latest response. */
  copyClaude: boolean;
}

export interface Config extends Preferences, Workspace {}

export const defaultPreferences: Preferences = {
  sidebar: "expanded",
  theme: "dark",
  confirm: "risky",
  projectFolder: null,
  copyClaude: true,
};

const defaultConfig = (): Config => ({ ...defaultPreferences, ...defaultWorkspace() });

function oneOf<T extends string>(options: readonly T[], value: unknown): T | undefined {
  return options.find((option) => option === value);
}

/**
 * Settings from before `version` was stored count as version 1. Version 2 added
 * categories and the toolbar.
 */
const VERSION = 2;

type Problem = "invalid" | "old";

/** Reads settings, replacing anything missing or invalid with its default. */
export function parseConfig(text: string): { config: Config; problems: Problem[] } {
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
    data = parsed as Record<string, unknown>;
  } catch {
    return { config: defaultConfig(), problems: ["invalid"] };
  }

  const { version = 1 } = data;
  let valid = version === 1 || version === VERSION;

  const read = <T>(key: keyof Config, parse: (value: unknown) => T | undefined, fallback: T): T => {
    if (data[key] === undefined) return fallback;
    const parsed = parse(data[key]);
    if (parsed === undefined) valid = false;
    return parsed ?? fallback;
  };
  /** Keeps the valid entries of a list and drops repeated ids. */
  const readList = <T extends { id: string }>(
    key: keyof Workspace,
    parse: (value: unknown) => T | undefined,
    fallback: readonly T[],
  ): T[] =>
    read(
      key,
      (value) => {
        if (!Array.isArray(value)) return;
        const items = new Map<string, T>();
        for (const entry of value) {
          const item = parse(entry);
          if (item && !items.has(item.id)) items.set(item.id, item);
        }
        if (items.size !== value.length) valid = false;
        return [...items.values()];
      },
      [...fallback],
    );

  // Version 1 had these same four categories and toolbar buttons built in, with
  // the same ids, so the defaults put every saved command where it was.
  const saved: Workspace = {
    categories: readList("categories", parseCategory, defaultCategories),
    commands: readList("commands", parseCommand, defaultCommands),
    toolbar: readList("toolbar", parseToolbarItem, defaultToolbar),
  };
  const workspace = repairLinks(saved);
  if (workspace !== saved) valid = false;

  const config: Config = {
    sidebar: read("sidebar", (v) => oneOf(sidebarModes, v), defaultPreferences.sidebar),
    theme: read("theme", (v) => oneOf(themes, v), defaultPreferences.theme),
    confirm: read("confirm", (v) => oneOf(confirmModes, v), defaultPreferences.confirm),
    projectFolder:
      data.projectFolder === null
        ? null
        : read("projectFolder", (v) => (typeof v === "string" && v ? v : undefined), null),
    copyClaude: read(
      "copyClaude",
      (v) => (typeof v === "boolean" ? v : undefined),
      defaultPreferences.copyClaude,
    ),
    ...workspace,
  };
  const problems: Problem[] = [];
  if (!valid) problems.push("invalid");
  if (version === 1) problems.push("old");
  return { config, problems };
}

/** Set when the file could not be read, so it is never replaced by defaults. */
let savingBlocked = false;

/** Loads saved settings. `problem` explains anything the user should know. */
export async function loadConfig(): Promise<{ config: Config; problem?: string }> {
  let text: string | null;
  try {
    text = await invoke<string | null>("config_load");
  } catch (error) {
    savingBlocked = true;
    return {
      config: defaultConfig(),
      problem: `${String(error)} Default settings are in use, and changes will not be saved.`,
    };
  }
  if (text === null) return { config: defaultConfig() };

  const { config, problems } = parseConfig(text);
  let problem: string | undefined;
  try {
    if (problems.includes("invalid")) {
      const backup = await invoke<string>("config_back_up", { reason: "invalid" });
      problem = `Some settings were invalid and were repaired or skipped. The original file was copied to ${backup}.`;
    }
    if (problems.includes("old")) {
      // Saved only once the copy exists, so an upgrade can always be undone.
      await invoke("config_back_up", { reason: "upgrade" });
      await saveConfig(config);
    }
  } catch (error) {
    problem = String(error);
  }
  return { config, problem };
}

export async function saveConfig(config: Config): Promise<void> {
  if (savingBlocked) return;
  await invoke("config_save", { text: JSON.stringify({ version: VERSION, ...config }, null, 2) });
}
