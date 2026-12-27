import { useEffect, useRef, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { GripVertical, X, type LucideIcon } from "lucide-react";

export const iconProps = { size: 15, strokeWidth: 1.75, "aria-hidden": true } as const;

export const toolbarButton =
  "flex h-7 items-center gap-1.5 rounded px-2 text-muted hover:bg-raised hover:text-ink active:bg-line";

export const button = "rounded border border-line px-3 py-1.5 hover:bg-line";

export const primaryButton =
  "rounded bg-gold px-3 py-1.5 font-medium text-screen hover:brightness-110";

export const field =
  "w-full rounded border border-line bg-screen px-2.5 py-1.5 text-ink placeholder:text-muted";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  hint?: string;
  title?: string;
  checked?: boolean;
  action: () => void;
  /** Right-click, for items that have their own menu. */
  onContextMenu?: (event: MouseEvent) => void;
}

const menuPanel =
  "fixed m-0 w-56 rounded-md border border-line bg-raised p-1 text-ink shadow-lg max-h-[calc(100vh-4rem)] overflow-y-auto";

function MenuItems({ items, close }: { items: MenuItem[]; close: () => void }) {
  return items.map(({ label, icon: Icon, hint, title, checked, action, onContextMenu }, index) => (
    <button
      key={index}
      type="button"
      title={title}
      aria-pressed={checked}
      onContextMenu={onContextMenu}
      onClick={() => {
        close();
        action();
      }}
      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left hover:bg-line"
    >
      {Icon && <Icon {...iconProps} className="shrink-0 text-muted" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="text-muted">{hint}</span>}
      {checked && <span className="size-2 rounded-full bg-gold" />}
    </button>
  ));
}

interface MenuProps {
  id: string;
  label: string;
  /** Tailwind classes that place the menu below its button. */
  position: string;
  items: MenuItem[];
}

/** Opened by a button with a matching `popoverTarget`. Escape closes it. */
export function Menu({ id, label, position, items }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={menu}
      id={id}
      popover="auto"
      role="group"
      aria-label={label}
      onToggle={(event) => {
        if (event.newState === "open") menu.current?.querySelector("button")?.focus();
      }}
      className={`${menuPanel} top-10 ${position}`}
    >
      <MenuItems items={items} close={() => menu.current?.hidePopover()} />
    </div>
  );
}

interface ContextMenuProps {
  label: string;
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

/** Shown at the pointer while mounted. */
export function ContextMenu({ label, x, y, items, onClose }: ContextMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.showPopover();
    menu.current?.querySelector("button")?.focus();
  }, []);
  return (
    <div
      ref={menu}
      popover="auto"
      role="group"
      aria-label={label}
      onToggle={(event) => {
        if (event.newState === "closed") onClose();
      }}
      style={{ left: `min(${x}px, calc(100vw - 15rem))`, top: y }}
      className={`${menuPanel} right-auto bottom-auto`}
    >
      <MenuItems items={items} close={() => menu.current?.hidePopover()} />
    </div>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  children: ReactNode;
}

export function Field({ label, error, children }: FieldProps) {
  return (
    <div>
      <label className="block">
        <span className="mb-1 block font-medium">{label}</span>
        {children}
      </label>
      {error && (
        <p role="alert" className="mt-1 text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface FormProps {
  saveLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** The body and buttons of a form inside a Modal. */
export function DialogForm({ saveLabel, onSubmit, onCancel, children }: FormProps) {
  return (
    <form
      noValidate
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="space-y-3 overflow-y-auto p-4">{children}</div>
      <footer className="flex justify-end gap-2 border-t border-line p-3">
        <button type="button" onClick={onCancel} className={button}>
          Cancel
        </button>
        <button type="submit" className={primaryButton}>
          {saveLabel}
        </button>
      </footer>
    </form>
  );
}

/** Reorders with a mouse drag, or with the arrow keys while focused. */
export function DragHandle({ name, onStep, ...handlers }: {
  name: string;
  onStep: (by: -1 | 1) => void;
  onPointerDown: (event: PointerEvent) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Move ${name}`}
      title="Drag to move, or use the arrow keys"
      {...handlers}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const handle = event.currentTarget;
        onStep(event.key === "ArrowUp" ? -1 : 1);
        // Moving the row in the page can drop the focus.
        requestAnimationFrame(() => handle.focus());
      }}
      className="cursor-grab touch-none rounded p-1 text-muted hover:text-ink"
    >
      <GripVertical {...iconProps} />
    </button>
  );
}

interface ModalProps {
  title: string;
  width: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({ title, width, onClose, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={onClose}
      className={`m-auto max-h-[calc(100vh-3rem)] flex-col rounded-lg border border-line bg-chrome text-ink shadow-xl open:flex ${width}`}
    >
      <header className="flex items-center justify-between border-b border-line py-2 pr-2 pl-4">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className={toolbarButton}>
          <X {...iconProps} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export interface Confirmation {
  title: string;
  message: string;
  /** Shown exactly as it will run. */
  command?: string;
  action: string;
  onConfirm: () => void;
}

export function ConfirmDialog({ request, onClose }: { request: Confirmation; onClose: () => void }) {
  return (
    <Modal title={request.title} width="w-[26rem]" onClose={onClose}>
      <div className="space-y-3 overflow-y-auto p-4">
        <p>{request.message}</p>
        {request.command && (
          <pre className="rounded border border-line bg-screen p-2.5 font-mono break-all whitespace-pre-wrap">
            {request.command}
          </pre>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-line p-3">
        <button type="button" autoFocus onClick={onClose} className={button}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            request.onConfirm();
          }}
          className={primaryButton}
        >
          {request.action}
        </button>
      </footer>
    </Modal>
  );
}
