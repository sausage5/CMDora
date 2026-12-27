import { useState } from "react";
import { limits, UNCATEGORIZED, validateName } from "../lib/commands.ts";
import type { Category } from "../lib/workspace.ts";
import { IconPicker } from "./IconPicker.tsx";
import { DialogForm, Field, field } from "./ui.tsx";

export const newCategory = (): Category => ({
  id: crypto.randomUUID(),
  name: "",
  icon: "Folder",
  collapsed: false,
});

interface FormProps<T> {
  initial: T;
  saveLabel: string;
  onCancel: () => void;
  onSave: (value: T) => void;
}

/** Edits the name and icon of a category or a toolbar item. */
export function LabelForm<T extends Pick<Category, "name" | "icon">>(
  { initial, saveLabel, onCancel, onSave }: FormProps<T>,
) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string>();
  return (
    <DialogForm
      saveLabel={saveLabel}
      onCancel={onCancel}
      onSubmit={() => {
        const problem = validateName(draft.name);
        setError(problem);
        if (!problem) onSave({ ...draft, name: draft.name.trim() });
      }}
    >
      <Field label="Name" error={error}>
        <input
          autoFocus
          value={draft.name}
          maxLength={limits.name}
          onChange={(event) => {
            setDraft({ ...draft, name: event.target.value });
            setError(undefined);
          }}
          className={field}
        />
      </Field>
      <IconPicker value={draft.icon} onChange={(icon) => setDraft({ ...draft, icon })} />
    </DialogForm>
  );
}

interface DeleteProps {
  category: Category;
  others: Category[];
  commandCount: number;
  onCancel: () => void;
  /** Null deletes the commands as well. */
  onDelete: (moveTo: string | null) => void;
}

/** Asks what should happen to the commands of a category that is not empty. */
export function DeleteCategoryForm({ category, others, commandCount, onCancel, onDelete }: DeleteProps) {
  const [choice, setChoice] = useState<"move" | "uncategorized" | "delete">("uncategorized");
  const [target, setTarget] = useState(others[0]?.id ?? "");
  const count = commandCount === 1 ? "1 command" : `${commandCount} commands`;
  const option = (value: typeof choice, label: string) => (
    <label className="flex items-center gap-2">
      <input
        type="radio"
        name="commands"
        checked={choice === value}
        onChange={() => setChoice(value)}
        className="size-4 accent-gold"
      />
      {label}
    </label>
  );
  return (
    <DialogForm
      saveLabel={choice === "delete" ? `Delete category and ${count}` : "Delete category"}
      onCancel={onCancel}
      onSubmit={() =>
        onDelete(choice === "delete" ? null : choice === "move" ? target : UNCATEGORIZED)
      }
    >
      <p>
        “{category.name}” contains {count}. What should happen to them?
      </p>
      {option("uncategorized", "Move them to Uncategorized")}
      {others.length > 0 && (
        <div className="flex items-center gap-3 whitespace-nowrap">
          {option("move", "Move them to")}
          <select
            aria-label="Destination category"
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
              setChoice("move");
            }}
            className={field}
          >
            {others.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      {option("delete", "Delete them too")}
    </DialogForm>
  );
}
