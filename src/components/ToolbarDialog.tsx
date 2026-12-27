import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { FileText, Folder, ListPlus, Puzzle, SquareTerminal } from "lucide-react";
import { limits, searchCommands, TOOLBAR_ONLY } from "../lib/commands.ts";
import { getIcon } from "../lib/icons.ts";
import {
  actionIds, actions, baseName, isOnToolbar, newActionItem, placeBeside, saveCommand, saveToolbarItem,
  step, type PathItem, type ToolbarItem, type Workspace,
} from "../lib/workspace.ts";
import { LabelForm } from "./CategoryForms.tsx";
import { CommandForm, newCommand } from "./CommandForm.tsx";
import { RowButton } from "./CommandManager.tsx";
import type { ItemView } from "./toolbarItem.ts";
import { button, DragHandle, field, iconProps, Modal } from "./ui.tsx";
import { useDragSort } from "./useDragSort.ts";

interface Props {
  workspace: Workspace;
  items: ItemView[];
  /** Opens directly on this item, for "Edit" on the toolbar. */
  editing?: ToolbarItem;
  onChange: (workspace: Workspace) => void;
  onRemove: (item: ToolbarItem) => void;
  onError: (message: string) => void;
  onClose: () => void;
}

type View = "home" | "new-command" | "commands" | "actions" | { item: ToolbarItem };

export function ToolbarDialog(props: Props) {
  const { workspace, items, editing, onChange, onClose } = props;
  const { categories, commands, toolbar } = workspace;
  const [view, setView] = useState<View>(editing ? { item: editing } : "home");
  const [query, setQuery] = useState("");
  /** Editing from the toolbar returns to the terminal, not to this dialog. */
  const done = editing ? onClose : () => setView("home");

  const drag = useDragSort({
    axis: "y",
    accepts: (_, target) => target.startsWith("item:"),
    onDrop: (dragged, { key, after }) =>
      onChange({ ...workspace, toolbar: placeBeside(toolbar, dragged.slice(5), key.slice(5), after) }),
  });

  const choosePath = async (type: PathItem["type"], current?: PathItem) => {
    try {
      const path = await open({
        directory: type === "folder",
        title: type === "folder" ? "Choose a folder" : "Choose a file",
        defaultPath: current?.path,
      });
      if (!path) return;
      const item: PathItem = current
        ? { ...current, path }
        : {
            id: crypto.randomUUID(),
            type,
            name: baseName(path).slice(0, limits.name),
            icon: type === "folder" ? "Folder" : "FileText",
            path,
          };
      setView({ item });
    } catch (error) {
      props.onError(`Could not open the picker. ${String(error)}`);
    }
  };

  if (view === "new-command") {
    return (
      <Modal title="Add a command" width="w-[34rem]" onClose={onClose}>
        <CommandForm
          initial={newCommand(TOOLBAR_ONLY)}
          onToolbar
          categories={categories}
          onCancel={done}
          onSave={(command) => {
            onChange(saveCommand(workspace, command, true));
            done();
          }}
        />
      </Modal>
    );
  }

  if (typeof view === "object") {
    const { item } = view;
    const isNew = !toolbar.some(({ id }) => id === item.id);
    if (item.type === "command") {
      const command = commands.find(({ id }) => id === item.commandId);
      if (!command) return null;
      return (
        <Modal title="Edit command" width="w-[34rem]" onClose={onClose}>
          <CommandForm
            initial={command}
            onToolbar
            categories={categories}
            onCancel={done}
            onSave={(saved, onToolbar) => {
              onChange(saveCommand(workspace, saved, onToolbar));
              done();
            }}
          />
        </Modal>
      );
    }
    const kind = item.type === "action" ? "built-in action" : item.type;
    return (
      <Modal title={`${isNew ? "Add a" : "Edit"} ${kind}`} width="w-[34rem]" onClose={onClose}>
        {item.type === "action" ? (
          <p className="px-4 pt-4 text-muted">{actions[item.action].description}</p>
        ) : (
          <div className="flex items-center gap-3 px-4 pt-4">
            <code data-path className="min-w-0 flex-1 break-all">
              {item.path}
            </code>
            <button
              type="button"
              onClick={() => void choosePath(item.type, item)}
              className={`${button} shrink-0`}
            >
              Change {item.type}
            </button>
          </div>
        )}
        <LabelForm
          initial={item}
          saveLabel={isNew ? "Add to toolbar" : "Save"}
          onCancel={done}
          onSave={({ name, icon }) => {
            // The path may have changed since the form opened, so it comes from the item.
            onChange(saveToolbarItem(workspace, { ...item, name, icon }));
            done();
          }}
        />
      </Modal>
    );
  }

  const back = (
    <footer className="border-t border-line p-3">
      <button type="button" onClick={() => setView("home")} className={button}>
        Back
      </button>
    </footer>
  );
  const choice = "flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-raised focus-visible:-outline-offset-2";

  if (view === "actions") {
    return (
      <Modal title="Add a built-in action" width="w-[34rem]" onClose={onClose}>
        <div className="overflow-y-auto py-2">
          {actionIds.map((id) => {
            const { name, icon, description } = actions[id];
            const Icon = getIcon(icon);
            const added = toolbar.some((item) => item.type === "action" && item.action === id);
            return (
              <button
                key={id}
                type="button"
                aria-label={name}
                onClick={() => {
                  onChange(saveToolbarItem(workspace, newActionItem(id)));
                  setView("home");
                }}
                className={choice}
              >
                <Icon {...iconProps} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block">{name}</span>
                  <span className="block truncate text-xs text-muted">{description}</span>
                </span>
                {added && <span className="shrink-0 text-xs text-muted">On the toolbar</span>}
              </button>
            );
          })}
        </div>
        {back}
      </Modal>
    );
  }

  if (view === "commands") {
    const available = commands.filter(({ id }) => !isOnToolbar(workspace, id));
    const matches = searchCommands(available, query);
    return (
      <Modal title="Add an existing command" width="w-[34rem]" onClose={onClose}>
        <div className="p-3">
          <input
            autoFocus
            type="search"
            aria-label="Search commands"
            placeholder="Search commands"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={field}
          />
        </div>
        <div className="h-80 overflow-y-auto border-t border-line py-2">
          {matches.map((command) => {
            const Icon = getIcon(command.icon);
            return (
              <button
                key={command.id}
                type="button"
                aria-label={command.name}
                onClick={() => {
                  onChange(saveCommand(workspace, command, true));
                  setView("home");
                }}
                className={choice}
              >
                <Icon {...iconProps} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{command.name}</span>
                  <code className="block truncate text-xs text-muted">{command.command}</code>
                </span>
              </button>
            );
          })}
          {matches.length === 0 && <p className="px-4 py-2 text-muted">No commands to add.</p>}
        </div>
        {back}
      </Modal>
    );
  }

  const types = [
    { label: "New command", hint: "Runs in the terminal", icon: SquareTerminal, action: () => setView("new-command") },
    { label: "Existing command", hint: "Shared with the sidebar", icon: ListPlus, action: () => { setQuery(""); setView("commands"); } },
    { label: "Folder", hint: "Opens in Explorer", icon: Folder, action: () => void choosePath("folder") },
    { label: "File", hint: "Opens in its default app", icon: FileText, action: () => void choosePath("file") },
    { label: "Built-in action", hint: "Claude, copy, clear and more", icon: Puzzle, action: () => setView("actions") },
  ];

  return (
    <Modal title="Customize toolbar" width="w-[34rem]" onClose={onClose}>
      <div data-drag-scroll className="overflow-y-auto pb-2">
        <h3 className="px-4 pt-3 pb-1 font-semibold">Add</h3>
        {types.map(({ label, hint, icon: Icon, action }) => (
          <button key={label} type="button" aria-label={label} onClick={action} className={choice}>
            <Icon {...iconProps} className="shrink-0 text-muted" />
            <span className="flex-1">{label}</span>
            <span className="text-xs text-muted">{hint}</span>
          </button>
        ))}
        <h3 className="mt-2 border-t border-line px-4 pt-3 pb-1 font-semibold">On the toolbar</h3>
        {items.length === 0 && <p className="px-4 py-1 text-muted">Nothing yet.</p>}
        <ul>
          {items.map(({ item, name, Icon }) => {
            const key = `item:${item.id}`;
            return (
              <li
                key={item.id}
                data-drop={key}
                className={`flex items-center gap-2 py-0.5 pr-2 pl-2 hover:bg-raised ${drag.dropClass(key)}`}
              >
                <DragHandle
                  name={name}
                  onPointerDown={drag.start(key)}
                  onStep={(by) => onChange({ ...workspace, toolbar: step(toolbar, item.id, by) })}
                />
                <Icon {...iconProps} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <RowButton icon="edit" name={name} onClick={() => setView({ item })} />
                <RowButton icon="delete" name={name} onClick={() => props.onRemove(item)} />
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
