/**
 * PromptTranslate VS Code Extension — Entry Point
 * UF-19: Command Handler
 *
 * Opens an interactive translate panel where the user inputs text,
 * selects direction (KR→EN or EN→KR), and views the result.
 * All heavy lifting is delegated to runPipeline() via the IF-level orchestrator.
 */

import * as vscode from "vscode";
import { runPipeline, preflightCheck, PipelineError } from "./if/pipeline";
import type { PipelineConfig } from "./if/pipeline";
import { TranslationDirection } from "./types";
import { openTranslatePanel, sendToPanel } from "./ui/sidePanel";
import { createStatusBar, updateStatusBar } from "./ui/statusBar";
import { getConfig, resolveLocalGlossaryPath } from "./ui/settings";
import { checkOllamaHealth } from "./llm/healthCheck";

/**
 * UF-19 — Extension activation: register all commands and initialize UI.
 */
export function activate(context: vscode.ExtensionContext): void {
  createStatusBar(context);

  // ── Command: Open Translate Panel (Ctrl+Shift+T) ──────────
  const translateCmd = vscode.commands.registerCommand(
    "promptTranslate.translate",
    () => translateHandler(context)
  );

  // ── Command: Context-menu — Translate Selection KR→EN ─────
  const toENCmd = vscode.commands.registerCommand(
    "promptTranslate.translateSelectionToEN",
    () => translateFromSelection("kr-to-en", context)
  );

  // ── Command: Context-menu — Translate Selection EN→KR ─────
  const toKRCmd = vscode.commands.registerCommand(
    "promptTranslate.translateSelectionToKR",
    () => translateFromSelection("en-to-kr", context)
  );

  // ── Command: Check Ollama Connection ──────────────────────
  const checkCmd = vscode.commands.registerCommand(
    "promptTranslate.checkOllama",
    () => ollamaCheckHandler()
  );

  // ── Command: Open Glossary Editor ─────────────────────────
  const glossaryCmd = vscode.commands.registerCommand(
    "promptTranslate.openGlossary",
    () => openGlossaryHandler()
  );

  context.subscriptions.push(translateCmd, toENCmd, toKRCmd, checkCmd, glossaryCmd);
}

export function deactivate(): void {}

// ─────────────────────────────────────────────────────────────
// UF-19: translateHandler — opens the interactive panel
// ─────────────────────────────────────────────────────────────

function translateHandler(context: vscode.ExtensionContext): void {
  const editor = vscode.window.activeTextEditor;
  const initialText = editor
    ? (editor.selection.isEmpty
        ? editor.document.getText()
        : editor.document.getText(editor.selection))
    : "";

  openTranslatePanel(context, initialText, handleTranslateRequest);
}

/**
 * Right-click context menu handler — translates the current selection
 * in the given direction and auto-runs the pipeline immediately.
 */
function translateFromSelection(
  direction: TranslationDirection,
  context: vscode.ExtensionContext
): void {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) {
    vscode.window.showInformationMessage(
      "Select text in the editor to translate."
    );
    return;
  }
  const text = editor.document.getText(editor.selection);
  openTranslatePanel(context, text, handleTranslateRequest, direction, true);
}

/**
 * Called by the panel each time the user clicks Translate.
 * Runs preflight + full pipeline, posts status/result/error back to the panel.
 */
async function handleTranslateRequest(
  text: string,
  direction: TranslationDirection
): Promise<void> {
  const cfg = getConfig();
  const localGlossaryPath = resolveLocalGlossaryPath();

  const pipelineConfig: PipelineConfig = {
    ollamaUrl: cfg.ollamaUrl,
    model: cfg.model,
    globalGlossaryPath: cfg.globalGlossaryPath,
    localGlossaryPath,
    tokenizer: cfg.tokenizer,
    params: { temperature: cfg.temperature, maxTokens: 4096 },
    translationDirection: direction,
  };

  updateStatusBar("translating");
  sendToPanel({ type: "status", text: "Checking Ollama connection..." });

  // ── Preflight ────────────────────────────────────────────
  try {
    await preflightCheck({ ollamaUrl: cfg.ollamaUrl, model: cfg.model });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("not found") || msg.includes("pull")) {
      const choice = await vscode.window.showWarningMessage(
        `Model "${cfg.model}" not found locally.`,
        "Pull Model",
        "Cancel"
      );
      if (choice === "Pull Model") {
        vscode.env.openExternal(
          vscode.Uri.parse(`https://ollama.com/library/${cfg.model}`)
        );
      }
    }
    updateStatusBar("ollama_error");
    sendToPanel({ type: "error", message: `Ollama not reachable: ${msg}` });
    return;
  }

  sendToPanel({ type: "status", text: "Translating..." });
  updateStatusBar("translating");

  // ── Run pipeline ─────────────────────────────────────────
  try {
    const result = await runPipeline(text, pipelineConfig);

    const score = (result.qualityReport.overallScore * 100).toFixed(0);
    const tokenNote = direction === "kr-to-en"
      ? `Saved ${result.tokenComparison.savingsPct.toFixed(0)}% tokens`
      : `Expanded by ${Math.abs(result.tokenComparison.savingsPct).toFixed(0)}% tokens`;
    updateStatusBar("done", `Score: ${score}/100 · ${tokenNote}`);

    sendToPanel({ type: "result", result, direction });
  } catch (err) {
    const stage = err instanceof PipelineError ? ` [${err.stage}]` : "";
    const message = (err as Error).message;
    updateStatusBar("error", message);
    sendToPanel({ type: "error", message: `PromptTranslate${stage}: ${message}` });
  }
}

// ─────────────────────────────────────────────────────────────
// UF-19: ollamaCheckHandler
// ─────────────────────────────────────────────────────────────

async function ollamaCheckHandler(): Promise<void> {
  const cfg = getConfig();
  const health = await checkOllamaHealth(cfg.ollamaUrl, cfg.model);

  if (health.status === "ok") {
    const modelMsg = health.modelLoaded
      ? `Model "${cfg.model}" is ready.`
      : `Model "${cfg.model}" NOT found. Run: ollama pull ${cfg.model}`;
    updateStatusBar("ollama_ok", `Latency: ${health.latencyMs}ms · ${modelMsg}`);
    vscode.window.showInformationMessage(
      `✅ Ollama OK (${health.latencyMs}ms) · ${modelMsg}`
    );
  } else {
    updateStatusBar("ollama_error");
    vscode.window.showErrorMessage(
      `❌ Ollama not reachable at ${cfg.ollamaUrl}.\n${health.errorMessage}`
    );
  }
}

// ─────────────────────────────────────────────────────────────
// UF-19: openGlossaryHandler
// ─────────────────────────────────────────────────────────────

async function openGlossaryHandler(): Promise<void> {
  const cfg = getConfig();
  const localPath = resolveLocalGlossaryPath();

  const targetPath = localPath || cfg.globalGlossaryPath;
  if (!targetPath) {
    vscode.window.showInformationMessage(
      "No glossary file configured. Set promptTranslate.globalGlossaryPath in settings."
    );
    return;
  }

  const uri = vscode.Uri.file(targetPath);
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc);
}
