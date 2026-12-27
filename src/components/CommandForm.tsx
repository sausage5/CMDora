import { useState } from "react";
import {
  limits, TOOLBAR_ONLY, UNCATEGORIZED, validateCommand, type Command, type CommandErrors,
} from "../lib/commands.ts";
import type { Category } from "../lib/workspace.ts";
import { IconPicker } from "./IconPicker.tsx";
import { DialogForm, Field, field } from "./ui.tsx";

export const newCommand = (category: string): Command => ({
  id: crypto.randomUUID(),
  name: "",
  command: "",
  description: "",
  category,
  icon: "Terminal",
});

interface Props {
  initial: Command;
  onToolbar: boolean;
  categories: Category[];
  onCancel: () => void;
  onSave: (command: Command, onToolbar: boolean) => void;
}

export function CommandForm({ initial, onToolbar, categories, onCancel, onSave }: Props) {
  const [draft, setDraft] = useState(initial);
  const [pinned, setPinned] = useState(onToolbar);
  const [errors, setErrors] = useState<CommandErrors>({});
  const toolbarOnly = draft.category === TOOLBAR_ONLY;

  const set = (changes: Partial<Command>) => {
    setDraft((current) => ({ ...current, ...changes }));
    // An edited field is checked again on save.
    const edited = Object.keys(changes);
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !edited.includes(key))),
    );
  };

  return (
    <DialogForm
      saveLabel="Save command"
      onCancel={onCancel}
      onSubmit={() => {
        const found = validateCommand(draft);
        setErrors(found);
        if (Object.keys(found).length > 0) return;
        const saved = {
          ...draft,
          name: draft.name.trim(),
          command: draft.command.trim(),
          description: draft.description.trim(),
        };
        onSave(saved, pinned || toolbarOnly);
      }}
    >
      <Field label="Name" error={errors.name}>
        <input
          autoFocus
          value={draft.name}
          maxLength={limits.name}
          onChange={(event) => set({ name: event.target.value })}
          className={field}
        />
      </Field>
      <Field label="Command" error={errors.command}>
        <input
          value={draft.command}
          maxLength={limits.command}
          spellCheck={false}
          placeholder="npm run build"
          onChange={(event) => set({ command: event.target.value })}
          className={`${field} font-mono`}
        />
      </Field>
      <Field label="Description (optional)" error={errors.description}>
        <input
          value={draft.description}
          maxLength={limits.description}
          onChange={(event) => set({ description: event.target.value })}
          className={field}
        />
      </Field>
      <Field label="Category">
        <select
          value={draft.category}
          onChange={(event) => set({ category: event.target.value })}
          className={field}
        >
          {categories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          <option value={UNCATEGORIZED}>Uncategorized</option>
          <option value={TOOLBAR_ONLY}>None, show on the toolbar only</option>
        </select>
      </Field>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={pinned || toolbarOnly}
          disabled={toolbarOnly}
          onChange={(event) => setPinned(event.target.checked)}
          className="size-4 accent-gold"
        />
        Show on the toolbar
      </label>
      <IconPicker value={draft.icon} onChange={(icon) => set({ icon })} />
    </DialogForm>
  );
}
