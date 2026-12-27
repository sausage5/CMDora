import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { loadConfig } from "./lib/config.ts";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

// The webview's own reload shortcuts and menu would end the running session.
window.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("keydown", (event) => {
  if (event.key === "F5" || (event.ctrlKey && event.key.toLowerCase() === "r")) {
    event.preventDefault();
  }
});

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// Loaded first so the window opens in the saved layout and folder.
const { config, problem } = await loadConfig();
document.documentElement.dataset.theme = config.theme;

createRoot(root).render(
  <StrictMode>
    <App initialConfig={config} problem={problem} />
  </StrictMode>,
);
