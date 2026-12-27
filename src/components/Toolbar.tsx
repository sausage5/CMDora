import {
  ChevronDown, Copy, Eraser, PanelLeft, PanelLeftClose, PanelLeftDashed, Plus, Settings,
} from "lucide-react";
import type { ReactNode } from "react";
import type { SidebarMode } from "../lib/config.ts";
import type { TerminalStatus } from "../lib/terminal.ts";
import { iconProps, Menu, toolbarButton } from "./ui.tsx";

interface Props {
  status: TerminalStatus;
  folder: string | null;
  sidebar: SidebarMode;
  onSidebar: (mode: SidebarMode) => void;
  /** The user's own shortcuts. */
  items: ReactNode;
  onCustomize: () => void;
  onCopySelection: () => void;
  onCopyOutput: () => void;
  onCopyAll: () => void;
  onClear: () => void;
  onSettings: () => void;
}

export const sidebarLabels: Record<SidebarMode, string> = {
  expanded: "Expanded",
  compact: "Compact",
  hidden: "Hidden",
};

const sidebarIcons = { expanded: PanelLeft, compact: PanelLeftDashed, hidden: PanelLeftClose };

export function Toolbar(props: Props) {
  const { status, folder, sidebar, items } = props;
  const SidebarIcon = sidebarIcons[sidebar];
  const sidebarItems = (Object.keys(sidebarLabels) as SidebarMode[]).map((mode) => ({
    label: sidebarLabels[mode],
    checked: mode === sidebar,
    action: () => props.onSidebar(mode),
  }));

  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2">
      <button
        type="button"
        aria-label="Sidebar"
        title={`Sidebar: ${sidebarLabels[sidebar].toLowerCase()}`}
        popoverTarget="sidebar-menu"
        className={toolbarButton}
      >
        <SidebarIcon {...iconProps} />
      </button>
      <Menu id="sidebar-menu" label="Sidebar" position="left-2 right-auto" items={sidebarItems} />
      <h1 className="ml-1 flex items-end gap-1 text-[15px] leading-none font-semibold">
        CMDora
        <span aria-hidden className="mb-px h-[3px] w-2 bg-gold" />
      </h1>
      <StatusIndicator status={status} folder={folder} />
      {items}
      <button
        type="button"
        aria-label="Customize toolbar"
        title="Add or arrange toolbar items"
        onClick={props.onCustomize}
        className={`${toolbarButton} shrink-0`}
      >
        <Plus {...iconProps} />
      </button>
      <span aria-hidden className="mx-1 h-4 w-px bg-line" />
      <button
        type="button"
        aria-label="Copy output"
        title="Copy the last command's output"
        onClick={props.onCopyOutput}
        className={toolbarButton}
      >
        <Copy {...iconProps} />
      </button>
      <button
        type="button"
        aria-label="More copy options"
        title="More copy options"
        popoverTarget="copy-menu"
        className={`${toolbarButton} -ml-1 px-0.5`}
      >
        <ChevronDown {...iconProps} size={13} />
      </button>
      <Menu
        id="copy-menu"
        label="Copy"
        position="left-auto right-14"
        items={[
          { label: "Copy selection", hint: "Ctrl+Shift+C", action: props.onCopySelection },
          { label: "Copy last output", action: props.onCopyOutput },
          { label: "Copy all", action: props.onCopyAll },
        ]}
      />
      <button
        type="button"
        aria-label="Clear terminal"
        title="Clear the terminal"
        onClick={props.onClear}
        className={toolbarButton}
      >
        <Eraser {...iconProps} />
      </button>
      <button
        type="button"
        aria-label="Settings"
        title="Settings"
        onClick={props.onSettings}
        className={toolbarButton}
      >
        <Settings {...iconProps} />
      </button>
    </header>
  );
}

function StatusIndicator({ status, folder }: { status: TerminalStatus; folder: string | null }) {
  const { dot, text } = describe(status);
  const details = [
    status.state === "running" && status.pid && `Process ID ${status.pid}`,
    folder && `Current folder: ${folder}`,
  ];
  return (
    <p
      data-shell-status
      className="ml-5 flex shrink-0 items-center gap-2 text-muted"
      title={details.filter(Boolean).join("\n")}
    >
      <span aria-hidden className={`size-2 rounded-full ${dot}`} />
      {text}
    </p>
  );
}

function describe(status: TerminalStatus): { dot: string; text: string } {
  switch (status.state) {
    case "starting":
      return { dot: "bg-muted", text: "Starting PowerShell" };
    case "running":
      return { dot: "bg-gold", text: status.shell };
    case "exited":
      return { dot: "border border-muted", text: `${status.shell} (ended)` };
    case "failed":
      return { dot: "bg-alert", text: "Could not start" };
  }
}
