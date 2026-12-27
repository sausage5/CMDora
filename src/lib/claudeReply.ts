import type { Command } from "./bufferText.ts";

/** What Claude Code last reported in one command, from its hook (src-tauri/src/claude.rs). */
export interface ClaudeReply {
  state: "idle" | "responding" | "done" | "failed" | "interrupted" | "blocked";
  /** Milliseconds since Claude reported it. */
  age: number;
  /** Claude's session file shows that the turn ended with this response. */
  ended: boolean;
  /** Markdown. Empty unless `state` is "done". */
  text: string;
}

const USE_COPY = "Nothing was copied. Type /copy in Claude to copy its response.";

/** Claude goes idle this soon after its final response, unless other hooks still run. */
const IDLE_WITHIN_MS = 400;

/** Times from the terminal and the hook can be apart by this much. */
const TOLERANCE_MS = 50;

/** Claude shows that it is working well within this time after Enter. */
const REACTS_WITHIN_MS = 1000;

/**
 * Returns Claude's latest response, or a notice explaining why there is none to
 * copy. Claude also reports a response when it goes on working afterwards, and the
 * hook can fail at any time. So a response counts only if something else confirms
 * that the turn ended with it, and nothing suggests that a later turn started.
 *
 * What was typed before the response does not matter: Enter also answers Claude's
 * questions, and an unanswered prompt would have kept Claude working. `now` and the
 * times in the command are from `performance.now()`.
 */
export function latestResponse(
  reply: ClaudeReply | null,
  { running, submittedAt, promptedAt, title }: Command,
  now: number,
): { text: string } | { notice: string } {
  if (!reply) {
    return { notice: `CMDora did not receive a response from Claude Code. ${USE_COPY}` };
  }
  if (reply.state === "blocked") {
    return {
      notice: `Your organization's Claude Code settings do not allow the plugin CMDora copies responses with. ${USE_COPY}`,
    };
  }
  const unfinished = running
    ? "Claude has not finished its response yet."
    : "Claude closed before it finished its response.";
  if (title?.busy) return { notice: unfinished };
  const at = now - reply.age;
  switch (reply.state) {
    case "idle":
      return { notice: "Claude has not responded yet." };
    case "responding":
      // Without a title, or with an idle one, the hook may have failed.
      return { notice: running && title ? `${unfinished} ${USE_COPY}` : unfinished };
    case "failed":
      return { notice: "Claude's last response ended with an error." };
    case "interrupted":
      return { notice: "Claude's last response was interrupted." };
    case "done": {
      if (title && title.busyAt > at + TOLERANCE_MS) {
        return { notice: `Claude has worked since its last reported response. ${USE_COPY}` };
      }
      // Claude does not report what else Enter can do, such as /rewind. The title
      // shows that an Enter in a menu started nothing, once it had time to change.
      if (promptedAt > at || (submittedAt > at && !(title && now - submittedAt > REACTS_WITHIN_MS))) {
        return { notice: `Claude has reported no response since you last pressed Enter. ${USE_COPY}` };
      }
      const idleAfter = title ? title.since - at : Infinity;
      if (!reply.ended && !(idleAfter > -TOLERANCE_MS && idleAfter < IDLE_WITHIN_MS)) {
        return { notice: `CMDora cannot confirm that this was Claude's final response. ${USE_COPY}` };
      }
      return reply.text.trim() ? { text: reply.text } : { notice: "Claude's last response had no text." };
    }
  }
}

/** Recognizes Claude Code's message when an administrator does not allow CMDora's plugin. */
export function isBlocked(output: string): boolean {
  return output.replace(/\s/g, "").includes("CLAUDE_CODE_PLUGIN_DIRSisdisabledbyyourorganization");
}

/** Claude shows a turning circle in the terminal's title while it works, and a star when idle. */
export function readTitle(title: string): { claude: boolean; busy?: boolean } {
  const [, sign] = /^(\S) /u.exec(title) ?? [];
  const busy = sign === "✳" ? false : sign && /[◐-◓\u2800-\u28ff]/.test(sign) ? true : undefined;
  return { claude: /^(?:\S )?Claude Code$/u.test(title), busy };
}

/** Mouse and focus reports and xterm.js's answers to queries, which are not typing. */
const REPORT = /^\x1b(\[<[\d;]+[Mm]|\[[IO]|\[[?>]?[\d;]*\$?[cRny]|[\]P][^]*)$/;
const ARROW = /^\x1b[[O][A-D]$/;
const DOWN = /^\x1b[[O]B$/;

/** Follows when Enter was last pressed in a program, from the input sent to it. */
export function trackSubmissions() {
  let submittedAt = 0;
  let promptedAt = 0;
  // What has been typed since then, or null when editing makes that unclear.
  let line: string | null = "";
  // Down does nothing at an empty prompt, so it means that a menu is open.
  let inMenu = false;
  const submit = (now: number, prompt: boolean) => {
    submittedAt = now;
    if (prompt) promptedAt = now;
  };
  return {
    note: (data: string, now: number) => {
      if (REPORT.test(data)) return;
      if (line === "" && DOWN.test(data)) inMenu = true;
      if (inMenu && ARROW.test(data)) return;
      if (data === "\r") {
        // Leaving Claude is not a prompt, so its last response stays current.
        const typed = line?.trim();
        const leaves = !!typed && ["/exit", "/quit", "exit", "quit"].includes(typed);
        if (!leaves) submit(now, line === null || line !== "");
        line = "";
      } else if (data.startsWith("\x1b")) {
        line = null; // A key such as an arrow, Alt+Enter for a new line, or a paste.
      } else if (data.includes("\r")) {
        submit(now, true);
        line = null;
      } else if (data === "\x03") {
        line = "";
      } else if (data === "\x7f") {
        line = line && line.slice(0, -1);
      } else if (/[\x00-\x1f]/.test(data)) {
        line = null;
      } else if (line !== null) {
        line += data;
      }
      inMenu = false;
    },
    /** `submittedAt` is any Enter, `promptedAt` one that may have sent a prompt. */
    read: () => ({ submittedAt, promptedAt }),
  };
}
