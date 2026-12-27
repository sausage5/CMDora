import { useEffect, useRef } from "react";
import type { Notice } from "../lib/terminal.ts";

interface Props {
  notices: Notice[];
  /** Must be stable: a new function restarts the timers. */
  onDone: (notice: Notice) => void;
}

export function Notices({ notices, onDone }: Props) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Shown again for each notice so that it is above any dialog opened since.
    list.current?.hidePopover();
    list.current?.showPopover();
  }, [notices]);

  // Every notice is a separate object, so its position in time identifies it.
  const keys = useRef(new WeakMap<Notice, number>());
  const nextKey = useRef(0);
  const keyOf = (notice: Notice) => {
    const key = keys.current.get(notice) ?? nextKey.current++;
    keys.current.set(notice, key);
    return key;
  };

  return (
    <div
      ref={list}
      popover="manual"
      className="pointer-events-none fixed top-14 right-5 left-auto m-0 max-w-sm bg-transparent text-ink"
    >
      <div className="flex flex-col items-end gap-2">
        {notices.map((notice) => (
          <NoticeItem key={keyOf(notice)} notice={notice} onDone={onDone} />
        ))}
      </div>
    </div>
  );
}

function NoticeItem({ notice, onDone }: { notice: Notice; onDone: Props["onDone"] }) {
  const isError = notice.kind === "error";
  useEffect(() => {
    const timer = setTimeout(() => onDone(notice), isError ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [notice, isError, onDone]);

  return (
    <p
      role={isError ? "alert" : "status"}
      data-notice={notice.kind}
      className={`rounded border bg-raised px-3 py-2 shadow-lg ${isError ? "border-alert" : "border-line"}`}
    >
      {notice.text}
    </p>
  );
}
