/**
 * System Pipeline Orchestrator
 *
 * Composes all IFs into the end-to-end translation pipeline:
 *   IF-04 (Glossary) ─┐
 *   IF-01 (Input)    ─┼→ IF-02 (Translation) → IF-03 (CrossCheck) → PipelineResult
 *   IF-05 (LLM)      ─┘  (preflight)
 *
 * This module is the single integration point consumed by the VS Code extension
 * (UF-19 in extension.ts). It replaces the ad-hoc orchestration in extension.ts
 * with a testable, typed pipeline.
 */

import {
  PipelineResult,
  LLMParams,
  TranslationDirection,
} from "../types";
import { runIF01InputPipeline, IF01Error } from "./if01InputPipeline";
import { runIF02TranslationEngine, IF02Error } from "./if02TranslationEngine";
import { runIF03CrossCheck, IF03Error } from "./if03CrossCheck";
import { runIF04GlossaryManager, IF04Error } from "./if04GlossaryManager";
import { runIF05Status, IF05Error } from "./if05LlmBackend";
import { HealthStatus } from "../types";

// ─── Public types ────────────────────────────────────────────

export interface PipelineConfig {
  ollamaUrl: string;
  model: string;
  globalGlossaryPath: string;
  localGlossaryPath: string;
  tokenizer?: "cl100k" | "o200k";
  params?: Partial<LLMParams>;
  /** Translation direction. Defaults to "kr-to-en". */
  translationDirection?: TranslationDirection;
}

export interface PipelineRunResult extends PipelineResult {
  /** Wall-clock time for the whole pipeline in ms. */
  totalLatencyMs: number;
  /** IF-level latency breakdown for profiling. */
  latencyBreakdown: {
    if01Ms: number;
    if02Ms: number;
    if03Ms: number;
  };
}

// ─── Integration Error ───────────────────────────────────────

export class PipelineError extends Error {
  public readonly stage: string;
  constructor(stage: string, message: string) {
    super(`[Pipeline:${stage}] ${message}`);
    this.name = "PipelineError";
    this.stage = stage;
  }
}

// ─── Preflight ───────────────────────────────────────────────

/**
 * Run a health check (IF-05) before starting the pipeline.
 * Call this once before runPipeline() to avoid mid-pipeline failures.
 *
 * @returns HealthStatus from IF-05
 * @throws  PipelineError if Ollama is down or model is not available
 */
export async function preflightCheck(
  config: Pick<PipelineConfig, "ollamaUrl" | "model">
): Promise<HealthStatus> {
  const { health } = await runIF05Status(config.ollamaUrl, config.model);
  if (health.status !== "ok") {
    throw new PipelineError(
      "IF-05",
      health.errorMessage ?? `Ollama unreachable at ${config.ollamaUrl}`
    );
  }
  if (!health.modelLoaded) {
    throw new PipelineError(
      "IF-05",
      `Model "${config.model}" not found locally. Run: ollama pull ${config.model}`
    );
  }
  return health;
}

// ─── Main Pipeline ───────────────────────────────────────────

const DEFAULT_PARAMS: LLMParams = { temperature: 0.1, maxTokens: 4096 };

/**
 * runPipeline — Execute the full KR→EN translation pipeline.
 *
 * Stage sequence:
 *   1. IF-04: Load & merge glossaries (sync)
 *   2. IF-01: Preprocess raw Korean text (sync)
 *   3. IF-02: Translate KR→EN (async, Ollama)
 *   4. IF-03: Back-translate + quality scoring (async, Ollama + tiktoken)
 *
 * @param rawText  Original Korean prompt text.
 * @param config   Pipeline configuration (Ollama URL, model, glossary paths, etc.)
 * @returns        PipelineRunResult with full translation results and latency data.
 * @throws         PipelineError on any stage failure, with stage tag in message.
 *
 * @example
 * const result = await runPipeline(
 *   "반드시 JSON으로 응답해야 합니다.",
 *   { ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b",
 *     globalGlossaryPath: "/glossaries/default.json", localGlossaryPath: "" }
 * );
 * result.translatedText        // → "You MUST respond in JSON."
 * result.qualityReport.overallScore // → ~0.92
 */
export async function runPipeline(
  rawText: string,
  config: PipelineConfig
): Promise<PipelineRunResult> {
  const totalStart = Date.now();
  const params: LLMParams = { ...DEFAULT_PARAMS, ...config.params };
  const direction: TranslationDirection = config.translationDirection ?? "kr-to-en";

  // ── Stage 1: IF-04 Glossary (sync) ────────────────────────
  let glossaryOutput;
  try {
    glossaryOutput = runIF04GlossaryManager({
      globalPath: config.globalGlossaryPath,
      localPath: config.localGlossaryPath,
    });
  } catch (e) {
    throw new PipelineError("IF-04", (e as Error).message);
  }

  // ── Stage 2: IF-01 Input Pipeline (sync) ──────────────────
  const if01Start = Date.now();
  let if01Out;
  try {
    if01Out = runIF01InputPipeline({ rawText });
  } catch (e) {
    throw new PipelineError("IF-01", (e as Error).message);
  }
  const if01Ms = Date.now() - if01Start;

  // ── Stage 3: IF-02 Translation Engine (async) ─────────────
  const if02Start = Date.now();
  let if02Out;
  try {
    if02Out = await runIF02TranslationEngine({
      segments: if01Out.segments,
      glossary: glossaryOutput.glossary,
      promptType: if01Out.promptType,
      translationStrategy: if01Out.translationStrategy,
      ollamaUrl: config.ollamaUrl,
      model: config.model,
      params,
      translationDirection: direction,
    });
  } catch (e) {
    throw new PipelineError("IF-02", (e as Error).message);
  }
  const if02Ms = Date.now() - if02Start;

  // ── Stage 4: IF-03 CrossCheck (async) ─────────────────────
  const if03Start = Date.now();
  let if03Out;
  try {
    if03Out = await runIF03CrossCheck({
      originalText: rawText,
      translatedText: if02Out.translatedText,
      glossary: glossaryOutput.glossary,
      ollamaUrl: config.ollamaUrl,
      model: config.model,
      tokenizer: config.tokenizer,
      translationDirection: direction,
    });
  } catch (e) {
    throw new PipelineError("IF-03", (e as Error).message);
  }
  const if03Ms = Date.now() - if03Start;

  const totalLatencyMs = Date.now() - totalStart;

  return {
    // PipelineResult fields
    originalText: rawText,
    translatedText: if02Out.translatedText,
    backTranslatedText: if03Out.backTranslatedText,
    diffResult: if03Out.diffResult,
    qualityReport: if03Out.qualityReport,
    tokenComparison: if03Out.tokenComparison,
    meta: if02Out.meta,
    // Extended fields
    totalLatencyMs,
    latencyBreakdown: { if01Ms, if02Ms, if03Ms },
  };
}
