import { useRef, useState } from "react";
import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { UNCATEGORIZED, type Command } from "../lib/commands.ts";
import type { SidebarMode } from "../lib/config.ts";
import { getIcon } from "../lib/icons.ts";
import type { Category } from "../lib/workspace.ts";
import { iconProps } from "./ui.tsx";

interface Props {
  mode: SidebarMode;
  categories: Category[];
  commands: Command[];
  onRun: (command: Command) => void;
  onToggle: (category: Category) => void;
  onManage: () => void;
}

interface Tip {
  title: string;
  description: string;
  command?: string;
  top: number;
}

const widths: Record<SidebarMode, string> = { expanded: "w-52", compact: "w-12", hidden: "w-0" };

const row =
  "flex h-8 w-full shrink-0 items-center gap-2.5 px-4 text-left text-muted hover:bg-raised hover:text-ink active:bg-line focus-visible:-outline-offset-2";

export function Sidebar({ mode, categories, commands, onRun, onToggle, onManage }: Props) {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const compact = mode === "compact";

  const hideTip = () => {
    clearTimeout(timer.current);
    setTip(null);
  };
  /** Describes a button after a short hover, or at once on keyboard focus. */
  const tipFor = (content: Omit<Tip, "top">) => {
    const show = (element: Element, delay: number) => {
      const top = element.getBoundingClientRect().top;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setTip({ ...content, top }), delay);
    };
    return {
      onMouseEnter: (event: React.MouseEvent) => show(event.currentTarget, 350),
      onMouseLeave: hideTip,
      onFocus: (event: React.FocusEvent) => {
        if (event.currentTarget.matches(":focus-visible")) show(event.currentTarget, 0);
      },
      onBlur: hideTip,
    };
  };

  const inGroup = (id: string) => commands.filter(({ category }) => category === id);
  const loose = inGroup(UNCATEGORIZED);
  const group = "mb-2 border-line not-first:border-t not-first:pt-2";

  const commandButton = (item: Command) => {
    const Icon = getIcon(item.icon);
    return (
      <button
        key={item.id}
        type="button"
        aria-label={item.name}
        data-command={item.command}
        onClick={() => {
          hideTip();
          onRun(item);
        }}
        {...tipFor({ title: item.name, description: item.description, command: item.command })}
        className={row}
      >
        <Icon {...iconProps} className="shrink-0" />
        {!compact && <span className="truncate">{item.name}</span>}
      </button>
    );
  };

  return (
    <aside
      aria-label="Commands"
      data-sidebar={mode}
      inert={mode === "hidden"}
      className={`flex shrink-0 flex-col overflow-hidden transition-[width] duration-150 ease-out ${widths[mode]} ${
        mode === "hidden" ? "" : "border-r border-line"
      }`}
    >
      <div
        onScroll={hideTip}
        className="min-h-0 flex-1 [scrollbar-width:none] overflow-x-hidden overflow-y-auto py-2"
      >
        {categories.map((category) => {
          const { id, name, icon, collapsed } = category;
          const items = inGroup(id);
          if (compact && !collapsed && items.length === 0) return null;
          const Icon = getIcon(icon);
          return (
            <section key={id} aria-label={name} className={group}>
              {/* Compact mode shows the category itself only while it is collapsed. */}
              {(!compact || collapsed) && (
                <h2>
                  <button
                    type="button"
                    aria-label={name}
                    aria-expanded={!collapsed}
                    onClick={() => {
                      hideTip();
                      onToggle(category);
                    }}
                    {...(compact ? tipFor({ title: name, description: "Show these commands." }) : {})}
                    className={`${row} font-semibold ${compact ? "" : "text-xs text-ink"}`}
                  >
                    <Icon {...iconProps} className="shrink-0" />
                    {!compact && (
                      <>
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        <ChevronRight
                          {...iconProps}
                          size={13}
                          className={`shrink-0 text-muted transition-transform duration-150 ${collapsed ? "" : "rotate-90"}`}
                        />
                      </>
                    )}
                  </button>
                </h2>
              )}
              {!collapsed && items.map(commandButton)}
              {!collapsed && items.length === 0 && (
                <p className="px-4 text-xs whitespace-nowrap text-muted">Nothing here yet.</p>
              )}
            </section>
          );
        })}
        {loose.length > 0 && (
          <section aria-label="Uncategorized" className={group}>
            {!compact && <h2 className="truncate px-4 pt-1 pb-1.5 text-xs font-semibold">Uncategorized</h2>}
            {loose.map(commandButton)}
          </section>
        )}
      </div>
      <button
        type="button"
        aria-label="Manage commands"
        onClick={() => {
          hideTip();
          onManage();
        }}
        {...tipFor({ title: "Manage commands", description: "Add, edit, reorder or delete commands." })}
        className={`${row} h-10 border-t border-line`}
      >
        <SlidersHorizontal {...iconProps} className="shrink-0" />
        {!compact && <span className="truncate">Manage commands</span>}
      </button>
      {tip && mode !== "hidden" && (
        <div
          role="tooltip"
          style={{ top: `min(${tip.top}px, calc(100vh - 6.5rem))` }}
          className={`pointer-events-none fixed z-10 max-w-72 rounded-md border border-line bg-raised px-3 py-2 shadow-lg ${
            compact ? "left-14" : "left-54"
          }`}
        >
          <p className="font-medium">{tip.title}</p>
          {tip.description && <p className="text-muted">{tip.description}</p>}
          {tip.command && <code className="line-clamp-2 break-all text-gold">{tip.command}</code>}
        </div>
      )}
    </aside>
  );
}
