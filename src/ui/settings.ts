/**
 * IF-06: VS Code UI
 * UF-22 — Settings Provider
 */

import * as vscode from "vscode";
import * as path from "path";

export interface ExtensionConfig {
  ollamaUrl: string;
  model: string;
  temperature: number;
  globalGlossaryPath: string;
  tokenizer: "cl100k" | "o200k";
}

/**
 * UF-22 — Read extension configuration from VS Code settings.
 */
export function getConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration("promptTranslate");
  return {
    ollamaUrl:         cfg.get<string>("ollamaUrl",         "http://localhost:11434"),
    model:             cfg.get<string>("model",             "qwen2.5:7b"),
    temperature:       cfg.get<number>("temperature",       0.1),
    globalGlossaryPath: cfg.get<string>("globalGlossaryPath", ""),
    tokenizer:         cfg.get<"cl100k" | "o200k">("tokenizer", "cl100k"),
  };
}

/**
 * UF-22 — Resolve local (workspace-level) glossary path.
 *
 * Looks for `.prompt-translate.json` or `prompt-translate-glossary.json`
 * in each workspace folder root.
 */
export function resolveLocalGlossaryPath(): string {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return "";

  const candidates = [
    ".prompt-translate.json",
    "prompt-translate-glossary.json",
  ];

  for (const folder of folders) {
    for (const name of candidates) {
      const fullPath = path.join(folder.uri.fsPath, name);
      const { existsSync } = require("fs") as typeof import("fs");
      if (existsSync(fullPath)) return fullPath;
    }
  }
  return "";
}
