import type { ReactNode } from "react";
import type { Config, ConfirmMode, Preferences, SidebarMode, Theme } from "../lib/config.ts";
import { sidebarLabels } from "./Toolbar.tsx";
import { button, field, Modal } from "./ui.tsx";

interface Props {
  config: Config;
  onChange: (changes: Partial<Preferences>) => void;
  onManage: () => void;
  onRestoreCommands: () => void;
  onReset: () => void;
  onClose: () => void;
}

const themeLabels: Record<Theme, string> = { dark: "Dark", light: "Light" };
const confirmLabels: Record<ConfirmMode, string> = {
  risky: "Commands that look destructive",
  always: "Every command",
};

export function SettingsDialog({ config, onChange, onManage, onRestoreCommands, onReset, onClose }: Props) {
  return (
    <Modal title="Settings" width="w-[29rem]" onClose={onClose}>
      <div className="space-y-4 overflow-y-auto p-4">
        <Row label="Sidebar">
          <Choice<SidebarMode>
            label="Sidebar"
            value={config.sidebar}
            options={sidebarLabels}
            onChange={(sidebar) => onChange({ sidebar })}
          />
        </Row>
        <Row label="Theme">
          <Choice<Theme>
            label="Theme"
            value={config.theme}
            options={themeLabels}
            onChange={(theme) => onChange({ theme })}
          />
        </Row>
        <Row label="Ask before running">
          <Choice<ConfirmMode>
            label="Ask before running"
            value={config.confirm}
            options={confirmLabels}
            onChange={(confirm) => onChange({ confirm })}
          />
        </Row>
        <Row label="Copy output in Claude">
          <Choice<"on" | "off">
            label="Copy output in Claude"
            value={config.copyClaude ? "on" : "off"}
            options={{ on: "Latest response", off: "Off" }}
            onChange={(choice) => onChange({ copyClaude: choice === "on" })}
          />
        </Row>
        <hr className="border-line" />
        <Row label="Commands">
          <div className="flex gap-2">
            <button type="button" onClick={onManage} className={button}>
              Manage
            </button>
            <button type="button" onClick={onRestoreCommands} className={button}>
              Restore defaults
            </button>
          </div>
        </Row>
        <Row label="Preferences">
          <button type="button" onClick={onReset} className={button}>
            Reset
          </button>
        </Row>
      </div>
    </Modal>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-center gap-3">
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}

function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      className={field}
    >
      {(Object.keys(options) as T[]).map((option) => (
        <option key={option} value={option}>
          {options[option]}
        </option>
      ))}
    </select>
  );
}
