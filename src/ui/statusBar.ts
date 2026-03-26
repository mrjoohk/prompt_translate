/**
 * IF-06: VS Code UI
 * UF-21 — Status Bar Manager
 */

import * as vscode from "vscode";

export type PipelineState =
  | "idle"
  | "translating"
  | "crosschecking"
  | "done"
  | "error"
  | "ollama_ok"
  | "ollama_error";

let statusBarItem: vscode.StatusBarItem | undefined;

/**
 * UF-21 — Create and manage the PromptTranslate status bar item.
 */
export function createStatusBar(context: vscode.ExtensionContext): vscode.StatusBarItem {
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = "promptTranslate.checkOllama";
  context.subscriptions.push(statusBarItem);
  updateStatusBar("idle");
  statusBarItem.show();
  return statusBarItem;
}

/**
 * UF-21 — Update status bar text and icon based on pipeline state.
 */
export function updateStatusBar(state: PipelineState, detail?: string): void {
  if (!statusBarItem) return;
  const map: Record<PipelineState, { text: string; tooltip: string; color?: string }> = {
    idle:          { text: "$(globe) PromptTranslate", tooltip: "Click to check Ollama connection" },
    translating:   { text: "$(sync~spin) Translating…", tooltip: "KR→EN translation in progress" },
    crosschecking: { text: "$(sync~spin) Cross-checking…", tooltip: "Back-translation in progress" },
    done:          { text: "$(check) Translated", tooltip: detail ?? "Translation complete" },
    error:         { text: "$(error) TranslateError", tooltip: detail ?? "An error occurred", color: new vscode.ThemeColor("statusBarItem.errorBackground").toString() },
    ollama_ok:     { text: "$(globe) Ollama ✓", tooltip: detail ?? "Ollama is running" },
    ollama_error:  { text: "$(warning) Ollama offline", tooltip: "Ollama not reachable — run: ollama serve" },
  };
  const { text, tooltip } = map[state];
  statusBarItem.text = text;
  statusBarItem.tooltip = tooltip;
}
