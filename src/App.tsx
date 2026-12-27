import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { CommandManager } from "./components/CommandManager.tsx";
import { Notices } from "./components/Notices.tsx";
import { SettingsDialog } from "./components/SettingsDialog.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { TerminalView } from "./components/TerminalView.tsx";
import { Toolbar } from "./components/Toolbar.tsx";
import { ToolbarDialog } from "./components/ToolbarDialog.tsx";
import { describeItem } from "./components/toolbarItem.ts";
import { ToolbarItems } from "./components/ToolbarItems.tsx";
import { ConfirmDialog, type Confirmation } from "./components/ui.tsx";
import { isRisky } from "./lib/commands.ts";
import { defaultPreferences, saveConfig, type Config } from "./lib/config.ts";
import { createSerialSender } from "./lib/serialSender.ts";
import type { Notice, TerminalHandle, TerminalStatus } from "./lib/terminal.ts";
import {
  isProgram, onlyCommandOf, removeToolbarItem, restoreDefaults, saveCategory,
  type ActionId, type PathItem, type ToolbarItem,
} from "./lib/workspace.ts";

/** A second click this soon after a command is part of a double-click. */
const DOUBLE_CLICK_MS = 500;

interface Props {
  initialConfig: Config;
  /** A problem found while loading the settings. */
  problem?: string;
}

export function App({ initialConfig, problem }: Props) {
  const [config, setConfig] = useState(initialConfig);
  /** Also current inside callbacks that outlive a render, like the picker. */
  const latestConfig = useRef(initialConfig);
  const [status, setStatus] = useState<TerminalStatus>({ state: "starting" });
  const [folder, setFolder] = useState<string | null>(null);
  const [session, setSession] = useState(0);
  const [notices, setNotices] = useState<Notice[]>(
    problem ? [{ kind: "error", text: problem }] : [],
  );
  const [dialog, setDialog] = useState<"settings" | "commands" | "toolbar" | null>(null);
  /** The item to edit when the toolbar dialog opens. */
  const [editing, setEditing] = useState<ToolbarItem>();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const terminal = useRef<TerminalHandle>(null);
  const lastRun = useRef(-Infinity);
  const choosingFolder = useRef(false);
  /** Errors stay until they time out. Anything else gives way to newer notices. */
  const setNotice = useCallback((notice: Notice) => {
    setNotices((current) => [...current.filter(({ kind }) => kind === "error"), notice].slice(-3));
  }, []);
  const clearNotice = useCallback((notice: Notice) => {
    setNotices((current) => current.filter((item) => item !== notice));
  }, []);

  const [save] = useState(() =>
    createSerialSender<Config>(
      saveConfig,
      (_, latest) => latest,
      (error) => setNotice({ kind: "error", text: String(error) }),
    ),
  );
  const update = useCallback((changes: Partial<Config>) => {
    const next = { ...latestConfig.current, ...changes };
    latestConfig.current = next;
    setConfig(next);
    save(next);
  }, [save]);

  const copyClaude = useCallback(() => latestConfig.current.copyClaude, []);
  const onClaudeBlocked = useCallback(() => {
    update({ copyClaude: false });
    setNotice({
      kind: "error",
      text: "Your organization's Claude Code settings do not allow the plugin CMDora copies responses with. CMDora has turned it off, so run Claude again.",
    });
  }, [update, setNotice]);
  useEffect(() => {
    invoke("claude_turn", { on: config.copyClaude }).catch((error: unknown) => {
      setNotice({ kind: "error", text: String(error) });
    });
  }, [config.copyClaude, setNotice]);

  useEffect(() => {
    document.documentElement.dataset.theme = config.theme;
    terminal.current?.setTheme(config.theme);
    getCurrentWindow().setTheme(config.theme).catch((error: unknown) => {
      setNotice({ kind: "error", text: `Could not change the title bar. ${String(error)}` });
    });
  }, [config.theme, setNotice]);

  // Return the keyboard to the terminal once every dialog is closed.
  const dialogOpen = dialog !== null || confirmation !== null;
  useEffect(() => {
    if (!dialogOpen) terminal.current?.focus();
  }, [dialogOpen]);

  const isDoubleClick = () => {
    const now = performance.now();
    if (now - lastRun.current < DOUBLE_CLICK_MS) return true;
    lastRun.current = now;
    return false;
  };

  const runCommand = (command: string) => {
    if (isDoubleClick()) return;
    if (!terminal.current?.checkReady()) return;
    const risky = isRisky(command);
    if (!risky && config.confirm !== "always") {
      terminal.current.run(command);
      return;
    }
    setConfirmation({
      title: "Run command",
      message: risky
        ? "This command can delete data, stop programs or run hidden code."
        : "Run this command in the terminal?",
      command,
      action: "Run",
      onConfirm: () => terminal.current?.run(command),
    });
  };

  const chooseFolder = async () => {
    if (choosingFolder.current || !terminal.current?.checkReady()) return;
    choosingFolder.current = true;
    try {
      const chosen = await open({
        directory: true,
        title: "Choose a project folder",
        defaultPath: folder ?? undefined,
      });
      // The shell may have become busy meanwhile; then nothing changes.
      if (chosen && terminal.current?.changeFolder(chosen)) update({ projectFolder: chosen });
    } catch (error) {
      setNotice({ kind: "error", text: `Could not open the folder picker. ${String(error)}` });
    } finally {
      choosingFolder.current = false;
      terminal.current?.focus();
    }
  };

  const openPath = async (path: string, kind: PathItem["type"]) => {
    try {
      await invoke("open_path", { path, kind });
    } catch (error) {
      setNotice({ kind: "error", text: String(error) });
    }
  };

  const openItem = ({ path, type }: PathItem) => {
    if (isDoubleClick()) return;
    if (type === "file" && isProgram(path)) {
      setConfirmation({
        title: "Run program",
        message: "Opening this file runs it as a program.",
        command: path,
        action: "Run",
        onConfirm: () => void openPath(path, type),
      });
    } else {
      void openPath(path, type);
    }
  };

  const openCurrentFolder = () => {
    if (isDoubleClick()) return;
    if (folder) void openPath(folder, "folder");
    else setNotice({ kind: "info", text: "The terminal is not in a folder that Explorer can open." });
  };

  const builtIn: Record<ActionId, () => void> = {
    claude: () => runCommand("claude"),
    "claude-continue": () => runCommand("claude --continue"),
    "choose-folder": () => void chooseFolder(),
    "open-folder": openCurrentFolder,
    "copy-selection": () => terminal.current?.copySelection(),
    "copy-output": () => terminal.current?.copyOutput(),
    "copy-all": () => terminal.current?.copyAll(),
    clear: () => terminal.current?.clear(),
    "manage-commands": () => setDialog("commands"),
  };

  const activate = (item: ToolbarItem) => {
    if (item.type === "action") {
      builtIn[item.action]();
    } else if (item.type === "command") {
      const command = config.commands.find(({ id }) => id === item.commandId);
      if (command) runCommand(command.command);
    } else {
      openItem(item);
    }
  };

  const removeItem = (item: ToolbarItem) => {
    const remove = () => update(removeToolbarItem(latestConfig.current, item));
    const command = onlyCommandOf(config, item);
    if (!command) {
      remove();
      return;
    }
    setConfirmation({
      title: "Delete command",
      message: `“${command.name}” is only on the toolbar, so removing it deletes the command.`,
      command: command.command,
      action: "Delete",
      onConfirm: remove,
    });
  };

  const openToolbarDialog = (item?: ToolbarItem) => {
    setEditing(item);
    setDialog("toolbar");
  };

  const toolbarItems = config.toolbar
    .map((item) => describeItem(item, config, folder))
    .filter((view) => view !== undefined);

  /**
   * Clicking the window's own controls or empty space must not take the
   * keyboard away from the terminal, or Ctrl+C and typing would go nowhere.
   */
  const keepTerminalFocus = (event: MouseEvent) => {
    const target = event.target as Element;
    if (target.closest("[data-terminal], [data-session-ended], dialog")) return;
    event.preventDefault();
    if (status.state === "running") terminal.current?.focus();
  };

  return (
    <div className="flex h-full flex-col" onMouseDown={keepTerminalFocus}>
      <Toolbar
        status={status}
        folder={folder}
        sidebar={config.sidebar}
        onSidebar={(sidebar) => update({ sidebar })}
        items={
          <ToolbarItems
            items={toolbarItems}
            toolbar={config.toolbar}
            onReorder={(toolbar) => update({ toolbar })}
            onActivate={activate}
            onEdit={openToolbarDialog}
            onRemove={removeItem}
            onUseFolder={(path) => terminal.current?.changeFolder(path)}
          />
        }
        onCustomize={() => openToolbarDialog()}
        onCopySelection={builtIn["copy-selection"]}
        onCopyOutput={builtIn["copy-output"]}
        onCopyAll={builtIn["copy-all"]}
        onClear={builtIn.clear}
        onSettings={() => setDialog("settings")}
      />
      <div className="flex min-h-0 flex-1">
        <Sidebar
          mode={config.sidebar}
          categories={config.categories}
          commands={config.commands}
          onRun={({ command }) => runCommand(command)}
          onToggle={(category) =>
            update({
              categories: saveCategory(config.categories, {
                ...category,
                collapsed: !category.collapsed,
              }),
            })
          }
          onManage={() => setDialog("commands")}
        />
        <TerminalView
          key={session}
          handle={terminal}
          status={status}
          theme={config.theme}
          folder={config.projectFolder}
          copyClaude={copyClaude}
          onClaudeBlocked={onClaudeBlocked}
          onStatus={setStatus}
          onNotice={setNotice}
          onFolder={setFolder}
          onRestart={() => setSession((n) => n + 1)}
        />
      </div>
      {dialog === "settings" && (
        <SettingsDialog
          config={config}
          onChange={update}
          onManage={() => setDialog("commands")}
          onRestoreCommands={() =>
            setConfirmation({
              title: "Restore default commands",
              message:
                "The original commands return to how they were, including any you edited or deleted. Your own commands, categories and toolbar are kept.",
              action: "Restore",
              onConfirm: () => update(restoreDefaults(config)),
            })
          }
          onReset={() =>
            setConfirmation({
              title: "Reset preferences",
              message:
                "The sidebar, theme, confirmation, Claude and project folder settings return to their defaults. Your commands, categories and toolbar are kept.",
              action: "Reset",
              onConfirm: () => update(defaultPreferences),
            })
          }
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "commands" && (
        <CommandManager
          workspace={config}
          onChange={update}
          onConfirm={setConfirmation}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "toolbar" && (
        <ToolbarDialog
          workspace={config}
          items={toolbarItems}
          editing={editing}
          onChange={update}
          onRemove={removeItem}
          onError={(text) => setNotice({ kind: "error", text })}
          onClose={() => setDialog(null)}
        />
      )}
      {confirmation && (
        <ConfirmDialog request={confirmation} onClose={() => setConfirmation(null)} />
      )}
      {notices.length > 0 && <Notices notices={notices} onDone={clearNotice} />}
    </div>
  );
}
