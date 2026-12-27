import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

export interface DropTarget {
  /** The value of the target's `data-drop` attribute. */
  key: string;
  after: boolean;
}

interface Options {
  axis: "x" | "y";
  /** Whether `dragged` can be dropped on `target`. Both are `data-drop` values. */
  accepts: (dragged: string, target: string) => boolean;
  onDrop: (dragged: string, target: DropTarget) => void;
}

/** Movement before a press counts as a drag, so clicks still work. */
const START_DISTANCE = 5;
const SCROLL_EDGE = 36;
const SCROLL_STEP = 7;

/**
 * Pointer-based drag and drop between elements marked with `data-drop`. The
 * browser's own version is unavailable because Tauri handles file drops itself.
 */
export function useDragSort(options: Options) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (key: string) => (down: ReactPointerEvent) => {
    if (down.button !== 0) return;
    stop.current?.();
    let point = { x: down.clientX, y: down.clientY };
    let drop: DropTarget | null = null;
    let active = false;
    let frame = 0;

    const update = () => {
      const { axis, accepts } = latest.current;
      drop = null;
      let element = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>("[data-drop]");
      // Look outwards, so that a row inside a group can also mean the group.
      while (element && !accepts(key, element.dataset.drop ?? "")) {
        element = element.parentElement?.closest<HTMLElement>("[data-drop]");
      }
      if (element?.dataset.drop && element.dataset.drop !== key) {
        const box = element.getBoundingClientRect();
        const after =
          axis === "x" ? point.x > box.left + box.width / 2 : point.y > box.top + box.height / 2;
        drop = { key: element.dataset.drop, after };
      }
      setTarget((old) => (old?.key === drop?.key && old?.after === drop?.after ? old : drop));
    };
    const scroll = () => {
      const list = document.elementFromPoint(point.x, point.y)?.closest("[data-drag-scroll]");
      if (list) {
        const { top, bottom } = list.getBoundingClientRect();
        if (point.y < top + SCROLL_EDGE) list.scrollBy(0, -SCROLL_STEP);
        else if (point.y > bottom - SCROLL_EDGE) list.scrollBy(0, SCROLL_STEP);
      }
      update();
      frame = requestAnimationFrame(scroll);
    };

    const events = new AbortController();
    const { signal } = events;
    const finish = () => {
      events.abort();
      cancelAnimationFrame(frame);
      stop.current = null;
      setDragged(null);
      setTarget(null);
      document.documentElement.style.cursor = "";
    };
    stop.current = finish;

    window.addEventListener(
      "pointermove",
      (move) => {
        point = { x: move.clientX, y: move.clientY };
        if (active) return;
        if (Math.hypot(point.x - down.clientX, point.y - down.clientY) < START_DISTANCE) return;
        active = true;
        setDragged(key);
        document.documentElement.style.cursor = "grabbing";
        scroll();
      },
      { signal },
    );
    window.addEventListener(
      "pointerup",
      () => {
        const wasActive = active;
        if (wasActive) update();
        const result = drop;
        finish();
        if (!wasActive) return;
        // The click that follows a drag must not also run the item.
        const block = (event: Event) => event.stopPropagation();
        window.addEventListener("click", block, { capture: true });
        setTimeout(() => window.removeEventListener("click", block, { capture: true }));
        if (result) latest.current.onDrop(key, result);
      },
      { signal },
    );
    window.addEventListener("pointercancel", finish, { signal });
    window.addEventListener("blur", finish, { signal });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !active) return;
        event.preventDefault();
        event.stopPropagation();
        finish();
      },
      { signal, capture: true },
    );
  };

  /** Classes for an element that can be dragged or dropped on. */
  const dropClass = (key: string): string => {
    if (key === dragged) return "opacity-40";
    if (target?.key !== key) return "";
    if (options.axis === "x") {
      return target.after ? "shadow-[2px_0_0_var(--color-gold)]" : "shadow-[-2px_0_0_var(--color-gold)]";
    }
    return target.after ? "shadow-[0_2px_0_var(--color-gold)]" : "shadow-[0_-2px_0_var(--color-gold)]";
  };

  return { start, dropClass, target };
}
