/**
 * IF-02: Translation Engine — Integration Module
 *
 * Public entry-point for the KR→EN translation stage.
 * Orchestrates: UF-04 → UF-05 → UF-06 → UF-07 (via UF-16) → UF-08
 *
 * REQ links: REQ-001 (Prompt-specialized KR→EN translation)
 *            REQ-007 (Instruction Intensity Mapping)
 *
 * Acceptance Criteria:
 *   - AC-1: Technical term preservation rate ≥ 95%  (REQ-001)
 *   - AC-2: Intensity keyword mapping accuracy ≥ 90%  (REQ-007)
 *   - AC-3: Response time ≤ 30 000 ms for 500-token input  (REQ-001 constraint)
 *   - AC-4: All [KEEP_N] placeholders restored in final output  (REQ-002)
 */

import {
  Segment,
  Glossary,
  PromptType,
  TranslationStrategy,
  TranslationResult,
  LLMParams,
  TranslationDirection,
} from "../types";
import { runTranslationEngine } from "../pipeline/translationEngine";

// ─── Public types ────────────────────────────────────────────

export interface IF02Input {
  /** Output of IF-01: preprocessed segments. */
  segments: Segment[];
  /** Merged glossary from IF-04. */
  glossary: Glossary;
  /** Prompt type classification from IF-01. */
  promptType: PromptType;
  /** Translation strategy from IF-01. */
  translationStrategy: TranslationStrategy;
  /** Ollama server URL. */
  ollamaUrl: string;
  /** Model name (e.g. "qwen2.5:7b"). */
  model: string;
  /** LLM generation parameters. */
  params: LLMParams;
  /** Translation direction. Defaults to "kr-to-en". */
  translationDirection?: TranslationDirection;
}

export interface IF02Output extends TranslationResult {
  /** Final translated English text (post-processed). */
  translatedText: string;
  /** Wall-clock latency of the full IF-02 pipeline in ms. */
  pipelineLatencyMs: number;
}

// ─── Integration Error ───────────────────────────────────────

export class IF02Error extends Error {
  constructor(message: string) {
    super(`[IF-02] ${message}`);
    this.name = "IF02Error";
  }
}

// ─── Entry Point ─────────────────────────────────────────────

/**
 * runIF02TranslationEngine — Translate preprocessed Korean segments to English.
 *
 * Integrates: UF-04 (injectGlossary) → UF-05 (mapIntensity)
 *           → UF-06 (buildTranslationPrompt) → UF-07 (llmTranslate via UF-16)
 *           → UF-08 (postProcess)
 *
 * @param input  IF02Input containing segments, glossary, model config
 * @returns      IF02Output with translatedText, meta, and pipelineLatencyMs
 * @throws       IF02Error if input segments are empty or translation times out
 *
 * @example
 * const out = await runIF02TranslationEngine({
 *   segments, glossary, promptType: "system",
 *   translationStrategy: { formality: "formal", preserveImperative: true },
 *   ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b",
 *   params: { temperature: 0.1, maxTokens: 4096 },
 * });
 * out.translatedText  // → "You MUST respond in JSON format..."
 */
export async function runIF02TranslationEngine(input: IF02Input): Promise<IF02Output> {
  const {
    segments, glossary, promptType, translationStrategy,
    ollamaUrl, model, params,
    translationDirection = "kr-to-en",
  } = input;

  // ── Guard ──────────────────────────────────────────────────
  if (!segments || segments.length === 0) {
    throw new IF02Error("segments must not be empty. Run IF-01 first.");
  }
  if (!model || model.trim() === "") {
    throw new IF02Error("model name must not be empty");
  }
  if (!ollamaUrl || ollamaUrl.trim() === "") {
    throw new IF02Error("ollamaUrl must not be empty");
  }

  // ── Dispatch to UF pipeline (UF-04 → UF-08) ───────────────
  const wallStart = Date.now();

  let result: TranslationResult;
  try {
    result = await runTranslationEngine(
      segments,
      glossary,
      promptType,
      translationStrategy,
      ollamaUrl,
      model,
      params,
      translationDirection,
    );
  } catch (e) {
    throw new IF02Error(`Translation pipeline failed: ${(e as Error).message}`);
  }

  const pipelineLatencyMs = Date.now() - wallStart;

  // ── Postcondition: non-empty output ───────────────────────
  assertIF02Postcondition(result.translatedText, pipelineLatencyMs);

  return {
    ...result,
    pipelineLatencyMs,
  };
}

// ─── Postcondition assertion ─────────────────────────────────

/**
 * Assert IF-02 postconditions.
 * AC-3: latency ≤ 30 000 ms (soft warn only — does not throw, logs warning)
 */
export function assertIF02Postcondition(
  translatedText: string,
  latencyMs: number,
): void {
  if (!translatedText || translatedText.trim().length === 0) {
    throw new IF02Error("Postcondition FAIL: translatedText is empty");
  }
  if (latencyMs > 30_000) {
    console.warn(
      `[IF-02] Warning: translation took ${latencyMs}ms, exceeding 30 000ms threshold (REQ-001 constraint).`
    );
  }
}
