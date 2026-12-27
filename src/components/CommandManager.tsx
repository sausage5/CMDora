import { useState } from "react";
import { FolderPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { searchCommands, TOOLBAR_ONLY, UNCATEGORIZED, type Command } from "../lib/commands.ts";
import { getIcon } from "../lib/icons.ts";
import {
  deleteCategory, deleteCommands, isOnToolbar, moveToCategory, placeBeside, placeCommand, saveCategory,
  saveCommand, step, stepCommand, type Category, type Workspace,
} from "../lib/workspace.ts";
import { DeleteCategoryForm, LabelForm, newCategory } from "./CategoryForms.tsx";
import { CommandForm, newCommand } from "./CommandForm.tsx";
import {
  button, DragHandle, field, iconProps, Modal, primaryButton, toolbarButton, type Confirmation,
} from "./ui.tsx";
import { useDragSort } from "./useDragSort.ts";

interface Props {
  workspace: Workspace;
  onChange: (workspace: Workspace) => void;
  onConfirm: (request: Confirmation) => void;
  onClose: () => void;
}

type View =
  | { type: "list" }
  | { type: "command"; command: Command }
  | { type: "category"; category: Category }
  | { type: "delete-category"; category: Category };

/** `data-drop` values: what kind of thing it is, then its id. */
const commandKey = (id: string) => `command:${id}`;
const categoryKey = (id: string) => `category:${id}`;
const idOf = (key: string) => key.slice(key.indexOf(":") + 1);
const isCommand = (key: string) => key.startsWith("command:");

export function CommandManager({ workspace, onChange, onConfirm, onClose }: Props) {
  const { categories, commands } = workspace;
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>({ type: "list" });
  const back = () => setView({ type: "list" });

  const drag = useDragSort({
    axis: "y",
    accepts: (dragged, target) => {
      if (target === categoryKey(TOOLBAR_ONLY)) return false;
      if (isCommand(dragged)) {
        const over = commands.find(({ id }) => id === idOf(target));
        return !isCommand(target) || over?.category !== TOOLBAR_ONLY;
      }
      return !isCommand(target) && target !== categoryKey(UNCATEGORIZED);
    },
    onDrop: (dragged, { key, after }) => {
      if (!isCommand(dragged)) {
        onChange({
          ...workspace,
          categories: placeBeside(categories, idOf(dragged), idOf(key), after),
        });
      } else if (isCommand(key)) {
        onChange({ ...workspace, commands: placeCommand(commands, idOf(dragged), idOf(key), after) });
      } else {
        onChange({ ...workspace, commands: moveToCategory(commands, idOf(dragged), idOf(key)) });
      }
    },
  });

  if (view.type === "command") {
    const { command } = view;
    const exists = commands.some(({ id }) => id === command.id);
    return (
      <Modal title={exists ? "Edit command" : "New command"} width="w-[34rem]" onClose={onClose}>
        <CommandForm
          initial={command}
          onToolbar={isOnToolbar(workspace, command.id)}
          categories={categories}
          onCancel={back}
          onSave={(saved, onToolbar) => {
            onChange(saveCommand(workspace, saved, onToolbar));
            back();
          }}
        />
      </Modal>
    );
  }

  if (view.type === "category") {
    const exists = categories.some(({ id }) => id === view.category.id);
    return (
      <Modal title={exists ? "Edit category" : "New category"} width="w-[34rem]" onClose={onClose}>
        <LabelForm
          initial={view.category}
          saveLabel="Save category"
          onCancel={back}
          onSave={(saved) => {
            onChange({ ...workspace, categories: saveCategory(categories, saved) });
            back();
          }}
        />
      </Modal>
    );
  }

  if (view.type === "delete-category") {
    const { category } = view;
    return (
      <Modal title="Delete category" width="w-[30rem]" onClose={onClose}>
        <DeleteCategoryForm
          category={category}
          others={categories.filter(({ id }) => id !== category.id)}
          commandCount={commands.filter((item) => item.category === category.id).length}
          onCancel={back}
          onDelete={(moveTo) => {
            onChange(deleteCategory(workspace, category.id, moveTo));
            back();
          }}
        />
      </Modal>
    );
  }

  const searching = query.trim() !== "";
  const matches = searchCommands(commands, query);
  const inGroup = (id: string) => matches.filter(({ category }) => category === id);

  const askToDelete = (category: Category) => {
    if (commands.some((item) => item.category === category.id)) {
      setView({ type: "delete-category", category });
      return;
    }
    onConfirm({
      title: "Delete category",
      message: `Delete the empty category “${category.name}”?`,
      action: "Delete",
      onConfirm: () => onChange(deleteCategory(workspace, category.id, UNCATEGORIZED)),
    });
  };

  const commandRow = (item: Command, movable: boolean) => {
    const Icon = getIcon(item.icon);
    const key = commandKey(item.id);
    return (
      <li
        key={item.id}
        data-drop={key}
        className={`flex items-center gap-2 py-1 pr-2 pl-6 hover:bg-raised ${drag.dropClass(key)}`}
      >
        {movable && (
          <DragHandle
            name={item.name}
            onPointerDown={drag.start(key)}
            onStep={(by) => onChange({ ...workspace, commands: stepCommand(commands, item.id, by) })}
          />
        )}
        <Icon {...iconProps} className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <p className="truncate">{item.name}</p>
          <code className="block truncate text-xs text-muted">{item.command}</code>
        </div>
        <RowButton icon="edit" name={item.name} onClick={() => setView({ type: "command", command: item })} />
        <RowButton
          icon="delete"
          name={item.name}
          onClick={() =>
            onConfirm({
              title: "Delete command",
              message: isOnToolbar(workspace, item.id)
                ? `Delete “${item.name}” from the sidebar and the toolbar?`
                : `Delete “${item.name}” from CMDora?`,
              action: "Delete",
              onConfirm: () => onChange(deleteCommands(workspace, [item.id])),
            })
          }
        />
      </li>
    );
  };

  const looseGroup = (id: string, name: string, movable: boolean) => {
    const items = inGroup(id);
    if (items.length === 0) return null;
    return (
      <section aria-label={name} data-drop={categoryKey(id)} className={drag.dropClass(categoryKey(id))}>
        <h3 className="px-4 pt-3 pb-1 font-semibold">{name}</h3>
        <ul>{items.map((item) => commandRow(item, movable))}</ul>
      </section>
    );
  };

  return (
    <Modal title="Manage commands" width="w-[36rem]" onClose={onClose}>
      <div className="flex gap-2 p-3">
        <input
          type="search"
          aria-label="Search commands"
          placeholder="Search commands"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={field}
        />
        <button
          type="button"
          onClick={() => setView({ type: "category", category: newCategory() })}
          className={`${button} flex shrink-0 items-center gap-1.5`}
        >
          <FolderPlus {...iconProps} />
          New category
        </button>
        <button
          type="button"
          onClick={() =>
            setView({ type: "command", command: newCommand(categories.at(-1)?.id ?? UNCATEGORIZED) })
          }
          className={`${primaryButton} flex shrink-0 items-center gap-1.5`}
        >
          <Plus {...iconProps} />
          New command
        </button>
      </div>
      <div data-drag-scroll className="h-[26rem] overflow-y-auto border-t border-line pb-3">
        {categories.map((category) => {
          const items = inGroup(category.id);
          if (searching && items.length === 0) return null;
          const Icon = getIcon(category.icon);
          const key = categoryKey(category.id);
          return (
            <section
              key={category.id}
              aria-label={category.name}
              data-drop={key}
              className={drag.dropClass(key)}
            >
              <div className="flex items-center gap-2 pt-2 pr-2 pb-0.5 pl-2">
                {!searching && (
                  <DragHandle
                    name={category.name}
                    onPointerDown={drag.start(key)}
                    onStep={(by) =>
                      onChange({ ...workspace, categories: step(categories, category.id, by) })
                    }
                  />
                )}
                <Icon {...iconProps} className="shrink-0" />
                <h3 className="min-w-0 flex-1 truncate font-semibold">{category.name}</h3>
                <RowButton
                  icon="add"
                  name={category.name}
                  onClick={() => setView({ type: "command", command: newCommand(category.id) })}
                />
                <RowButton icon="edit" name={category.name} onClick={() => setView({ type: "category", category })} />
                <RowButton icon="delete" name={category.name} onClick={() => askToDelete(category)} />
              </div>
              {items.length > 0 ? (
                <ul>{items.map((item) => commandRow(item, !searching))}</ul>
              ) : (
                <p className="py-1 pl-14 text-muted">No commands yet.</p>
              )}
            </section>
          );
        })}
        {looseGroup(UNCATEGORIZED, "Uncategorized", !searching)}
        {looseGroup(TOOLBAR_ONLY, "Toolbar only", false)}
        {searching && matches.length === 0 && (
          <p className="p-4 text-muted">No command matches “{query}”.</p>
        )}
        {!searching && categories.length === 0 && commands.length === 0 && (
          <p className="p-4 text-muted">Nothing here yet. Create a category or a command.</p>
        )}
      </div>
    </Modal>
  );
}

const rowIcons = { add: Plus, edit: Pencil, delete: Trash2 };
const rowLabels = {
  add: (name: string) => `Add a command to ${name}`,
  edit: (name: string) => `Edit ${name}`,
  delete: (name: string) => `Delete ${name}`,
};

interface RowButtonProps {
  icon: keyof typeof rowIcons;
  name: string;
  onClick: () => void;
}

export function RowButton({ icon, name, onClick }: RowButtonProps) {
  const Icon = rowIcons[icon];
  const label = rowLabels[icon](name);
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={`${toolbarButton} shrink-0`}>
      <Icon {...iconProps} />
    </button>
  );
}
