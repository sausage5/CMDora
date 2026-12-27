import { useState } from "react";
import { getIcon, iconLabel, searchIcons, type IconName } from "../lib/icons.ts";
import { field, iconProps } from "./ui.tsx";

interface Props {
  value: IconName;
  onChange: (icon: IconName) => void;
}

export function IconPicker({ value, onChange }: Props) {
  const [query, setQuery] = useState("");
  const Selected = getIcon(value);
  const matches = searchIcons(query);

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 font-medium">Icon</legend>
      <div className="flex items-center gap-3">
        <span
          data-selected-icon={value}
          className="flex size-9 shrink-0 items-center justify-center rounded border border-gold text-gold"
        >
          <Selected {...iconProps} size={19} />
        </span>
        <span className="w-32 shrink-0 truncate">{iconLabel(value)}</span>
        <input
          type="search"
          aria-label="Search icons"
          placeholder="Search icons"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault(); // Do not submit the form.
          }}
          className={field}
        />
      </div>
      <div className="grid h-36 auto-rows-min grid-cols-[repeat(auto-fill,2.25rem)] gap-1 overflow-y-auto rounded border border-line bg-screen p-1.5">
        {matches.map((name) => {
          const Icon = getIcon(name);
          return (
            <button
              key={name}
              type="button"
              aria-label={iconLabel(name)}
              aria-pressed={name === value}
              title={iconLabel(name)}
              onClick={() => onChange(name)}
              className={`flex size-9 items-center justify-center rounded ${
                name === value ? "bg-line text-gold" : "text-muted hover:bg-raised hover:text-ink"
              }`}
            >
              <Icon {...iconProps} size={17} />
            </button>
          );
        })}
        {matches.length === 0 && (
          <p className="col-span-full p-2 text-muted">No icon matches “{query}”.</p>
        )}
      </div>
    </fieldset>
  );
}
