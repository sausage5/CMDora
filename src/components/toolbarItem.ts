import { getIcon } from "../lib/icons.ts";
import { actions, type ToolbarItem, type Workspace } from "../lib/workspace.ts";
import type { LucideIcon } from "lucide-react";

export interface ItemView {
  item: ToolbarItem;
  name: string;
  Icon: LucideIcon;
  tooltip: string;
}

/** Works out how an item looks. Undefined if its command no longer exists. */
export function describeItem(
  item: ToolbarItem,
  { commands }: Pick<Workspace, "commands">,
  folder: string | null,
): ItemView | undefined {
  if (item.type === "command") {
    const command = commands.find(({ id }) => id === item.commandId);
    if (!command) return;
    const lines = [command.name, command.description, command.command];
    const tooltip = lines.filter(Boolean).join("\n");
    return { item, name: command.name, Icon: getIcon(command.icon), tooltip };
  }
  const lines = [item.name];
  if (item.type === "action") {
    lines.push(actions[item.action].description);
    const usesFolder = item.action === "choose-folder" || item.action === "open-folder";
    if (usesFolder && folder) lines.push(`Current folder: ${folder}`);
  } else {
    lines.push(`${item.type === "folder" ? "Open in Explorer" : "Open"}: ${item.path}`);
  }
  return { item, name: item.name, Icon: getIcon(item.icon), tooltip: lines.join("\n") };
}
