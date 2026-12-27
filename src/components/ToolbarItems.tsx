import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Ellipsis } from "lucide-react";
import { placeBeside, type ToolbarItem } from "../lib/workspace.ts";
import type { ItemView } from "./toolbarItem.ts";
import { ContextMenu, iconProps, Menu, toolbarButton, type MenuItem } from "./ui.tsx";
import { useDragSort } from "./useDragSort.ts";

interface Props {
  items: ItemView[];
  toolbar: ToolbarItem[];
  onReorder: (toolbar: ToolbarItem[]) => void;
  onActivate: (item: ToolbarItem) => void;
  onEdit: (item: ToolbarItem) => void;
  onRemove: (item: ToolbarItem) => void;
  onUseFolder: (path: string) => void;
}

const GAP = 4;

/** The user's own shortcuts. Those that do not fit go into an overflow menu. */
export function ToolbarItems(props: Props) {
  const { items, toolbar, onActivate } = props;
  const area = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(items.length);
  const [menu, setMenu] = useState<{ view: ItemView; x: number; y: number } | null>(null);

  // The hidden ruler holds every item, so widths are known for hidden ones too.
  const signature = items.map(({ item, name }) => `${item.id}:${name}`).join("\n");
  useLayoutEffect(() => {
    const measure = () => {
      if (!area.current || !ruler.current) return;
      const widths = Array.from(ruler.current.children, (child) => child.getBoundingClientRect().width);
      const moreButton = widths.pop() ?? 0;
      const available = area.current.clientWidth;
      const total = widths.reduce((sum, width) => sum + width + GAP, -GAP);
      let count = widths.length;
      if (total > available) {
        let used = moreButton;
        count = widths.findIndex((width) => (used += width + GAP) > available);
      }
      setVisible(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (area.current) observer.observe(area.current);
    return () => observer.disconnect();
  }, [signature]);

  const drag = useDragSort({
    axis: "x",
    accepts: (_, target) => target.startsWith("toolbar:"),
    onDrop: (dragged, { key, after }) =>
      props.onReorder(placeBeside(toolbar, dragged.slice(8), key.slice(8), after)),
  });

  const openMenu = (view: ItemView) => (event: MouseEvent) => {
    event.preventDefault();
    setMenu({ view, x: event.clientX, y: event.clientY });
  };
  const menuItems = ({ item }: ItemView): MenuItem[] => {
    const common = [
      { label: "Edit", action: () => props.onEdit(item) },
      { label: "Remove from toolbar", action: () => props.onRemove(item) },
    ];
    if (item.type !== "folder") return common;
    return [
      { label: "Open in Explorer", action: () => onActivate(item) },
      { label: "Switch terminal here", action: () => props.onUseFolder(item.path) },
      ...common,
    ];
  };

  const label = ({ name, Icon }: ItemView) => (
    <>
      <Icon {...iconProps} className="shrink-0" />
      <span className="max-w-32 truncate">{name}</span>
    </>
  );
  const shown = items.slice(0, visible);
  const hidden = items.slice(visible);

  return (
    <div ref={area} className="relative ml-3 flex min-w-0 flex-1 justify-end gap-1">
      {shown.map((view) => {
        const key = `toolbar:${view.item.id}`;
        return (
          <button
            key={view.item.id}
            type="button"
            data-drop={key}
            data-toolbar-item={view.item.type}
            title={view.tooltip}
            onPointerDown={drag.start(key)}
            onContextMenu={openMenu(view)}
            onClick={() => onActivate(view.item)}
            className={`${toolbarButton} shrink-0 touch-none ${drag.dropClass(key)}`}
          >
            {label(view)}
          </button>
        );
      })}
      {hidden.length > 0 && (
        <button
          type="button"
          aria-label="More toolbar items"
          title={`${hidden.length} more`}
          popoverTarget="overflow-menu"
          className={`${toolbarButton} shrink-0`}
        >
          <Ellipsis {...iconProps} />
        </button>
      )}
      <Menu
        id="overflow-menu"
        label="More toolbar items"
        position="left-auto right-40"
        items={hidden.map((view) => ({
          label: view.name,
          icon: view.Icon,
          title: view.tooltip,
          action: () => onActivate(view.item),
          onContextMenu: openMenu(view),
        }))}
      />
      <div ref={ruler} inert className="invisible absolute top-0 left-0 flex h-0 overflow-hidden">
        {items.map((view) => (
          <span key={view.item.id} className={`${toolbarButton} shrink-0`}>
            {label(view)}
          </span>
        ))}
        <span className={`${toolbarButton} shrink-0`}>
          <Ellipsis {...iconProps} />
        </span>
      </div>
      {menu && (
        <ContextMenu
          key={menu.view.item.id}
          label={menu.view.name}
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.view)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
