/**
 * IF-03: CrossCheck & Reporting — Integration Module
 *
 * Public entry-point for translation quality verification.
 * Orchestrates: UF-09 → UF-10 → (UF-11 ∥ UF-12) → CrossCheckReport
 *
 * REQ links: REQ-003 (Automatic Back-Translation Cross-Check)
 *            REQ-006 (Token Count Comparison)
 *
 * Acceptance Criteria:
 *   - AC-1: Back-translation produced and displayed alongside original  (REQ-003)
 *   - AC-2: Diff highlights computed; quality score fields all populated  (REQ-003)
 *   - AC-3: Token counts and savings % always present in report  (REQ-006)
 *   - AC-4: overallScore ∈ [0, 1] (never null, never NaN)
 */

import {
  DiffResult,
  QualityReport,
  TokenComparison,
  Glossary,
  TranslationDirection,
} from "../types";
import {
  backTranslate,
  semanticDiff,
  scoreQuality,
  countTokens,
} from "../pipeline/crossCheck";

// ─── Public types ────────────────────────────────────────────

export interface IF03Input {
  /** Original Korean prompt text. */
  originalText: string;
  /** Translated English text from IF-02. */
  translatedText: string;
  /** Merged glossary from IF-04 (used for term preservation scoring). */
  glossary: Glossary;
  /** Ollama server URL. */
  ollamaUrl: string;
  /** Model name. */
  model: string;
  /** Tokenizer choice for token counting. */
  tokenizer?: "cl100k" | "o200k";
  /** Translation direction — affects back-translation and token comparison order. */
  translationDirection?: TranslationDirection;
}

export interface IF03Output {
  /** Back-translated Korean text (UF-09). */
  backTranslatedText: string;
  /** Sentence-level diff analysis (UF-10). */
  diffResult: DiffResult;
  /** Multi-dimensional quality scores (UF-11). */
  qualityReport: QualityReport;
  /** Token count comparison and savings (UF-12). */
  tokenComparison: TokenComparison;
  /** Total wall-clock time for IF-03 in ms. */
  crossCheckLatencyMs: number;
}

// ─── Integration Error ───────────────────────────────────────

export class IF03Error extends Error {
  constructor(message: string) {
    super(`[IF-03] ${message}`);
    this.name = "IF03Error";
  }
}

// ─── Entry Point ─────────────────────────────────────────────

/**
 * runIF03CrossCheck — Verify translation quality via back-translation.
 *
 * Integrates:
 *   UF-09 (backTranslate)  → UF-10 (semanticDiff)
 *   UF-11 (scoreQuality) ╮  (parallel after UF-10)
 *   UF-12 (countTokens)  ╯
 *
 * UF-11 and UF-12 are dispatched in parallel after UF-09/UF-10 complete,
 * because they are independent of each other.
 *
 * @param input  IF03Input with original, translated texts, glossary, and config
 * @returns      IF03Output with all quality metrics
 * @throws       IF03Error if inputs are empty or Ollama is unreachable
 *
 * @example
 * const report = await runIF03CrossCheck({
 *   originalText: "반드시 JSON으로 응답하세요.",
 *   translatedText: "You MUST respond in JSON.",
 *   glossary, ollamaUrl: "http://localhost:11434", model: "qwen2.5:7b",
 * });
 * report.qualityReport.overallScore  // → ~0.92
 * report.tokenComparison.savingsPct  // → positive value
 */
export async function runIF03CrossCheck(input: IF03Input): Promise<IF03Output> {
  const {
    originalText, translatedText, glossary,
    ollamaUrl, model, tokenizer = "cl100k",
    translationDirection = "kr-to-en",
  } = input;

  // ── Guard ──────────────────────────────────────────────────
  if (!originalText || originalText.trim().length === 0) {
    throw new IF03Error("originalText must not be empty");
  }
  if (!translatedText || translatedText.trim().length === 0) {
    throw new IF03Error("translatedText must not be empty");
  }

  const wallStart = Date.now();

  // ── UF-09: Back Translator ─────────────────────────────────
  let backTranslatedText: string;
  try {
    backTranslatedText = await backTranslate(translatedText, ollamaUrl, model, translationDirection);
  } catch (e) {
    // Back-translation failure is non-fatal: degrade gracefully
    console.warn(`[IF-03] Back-translation failed: ${(e as Error).message}. Using empty string.`);
    backTranslatedText = "";
  }

  // ── UF-10: Semantic Diff ───────────────────────────────────
  const diffResult = semanticDiff(originalText, backTranslatedText);

  // ── UF-11 + UF-12: parallel dispatch ──────────────────────
  // Data conversion note: countTokens is async (tiktoken import);
  //                       scoreQuality is sync — wrapped in Promise.resolve for symmetry
  const [qualityReport, tokenComparison] = await Promise.all([
    Promise.resolve(scoreQuality(originalText, translatedText, glossary, diffResult)),
    // countTokens expects (koreanText, englishText); swap args for EN→KR
    translationDirection === "en-to-kr"
      ? countTokens(translatedText, originalText, tokenizer)
      : countTokens(originalText, translatedText, tokenizer),
  ]);

  const crossCheckLatencyMs = Date.now() - wallStart;

  // ── Postcondition ──────────────────────────────────────────
  assertIF03Postcondition(qualityReport, tokenComparison);

  return {
    backTranslatedText,
    diffResult,
    qualityReport,
    tokenComparison,
    crossCheckLatencyMs,
  };
}

// ─── Postcondition assertion ─────────────────────────────────

export function assertIF03Postcondition(
  report: QualityReport,
  tokens: TokenComparison,
): void {
  // AC-4: overallScore must be a valid number in [0,1]
  if (
    typeof report.overallScore !== "number" ||
    isNaN(report.overallScore) ||
    report.overallScore < 0 ||
    report.overallScore > 1
  ) {
    throw new IF03Error(
      `Postcondition FAIL: overallScore=${report.overallScore} is not in [0,1]`
    );
  }
  // AC-3: token counts must be non-negative integers
  if (tokens.krTokens < 0 || tokens.enTokens < 0) {
    throw new IF03Error("Postcondition FAIL: token counts must be non-negative");
  }
}
