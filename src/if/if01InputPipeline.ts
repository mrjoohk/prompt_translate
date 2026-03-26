/**
 * IF-01: Input Pipeline — Integration Module
 *
 * Public entry-point for the input preprocessing stage.
 * Orchestrates: UF-01 → UF-02 → [round-trip guard] → UF-03
 *
 * REQ links: REQ-002 (Structure Preservation)
 *
 * Acceptance Criteria (from REQ-002):
 *   - AC-1: XML/MD/code/placeholder structures detected with 0 false-negatives
 *   - AC-2: Round-trip reconstruction of segments must equal original text (byte-identical)
 *   - AC-3: Prompt type classified correctly (≥ 90% accuracy on benchmark)
 */

import {
  Segment,
  PromptType,
  TranslationStrategy,
  Structure,
} from "../types";
import {
  detectStructures,
  splitSegments,
  verifyRoundTrip,
  classifyPromptType,
} from "../pipeline/inputPipeline";

// ─── Public types ────────────────────────────────────────────

export interface IF01Input {
  /** Raw Korean (or mixed) prompt text. UTF-8, 1–10 000 chars. */
  rawText: string;
}

export interface IF01Output {
  /** Ordered segments ready for translation/preservation. */
  segments: Segment[];
  /** Detected structures (for diagnostics / UI). */
  structures: Structure[];
  /** "system" | "user" | "mixed" */
  promptType: PromptType;
  /** Derived translation strategy for downstream IF-02. */
  translationStrategy: TranslationStrategy;
  /** Total char length of all translatable segments. */
  translatableCharCount: number;
}

// ─── Integration Error ───────────────────────────────────────

export class IF01Error extends Error {
  constructor(message: string) {
    super(`[IF-01] ${message}`);
    this.name = "IF01Error";
  }
}

// ─── Entry Point ─────────────────────────────────────────────

/**
 * runIF01InputPipeline — Preprocess a raw Korean prompt.
 *
 * Integrates: UF-01 (detectStructures) → UF-02 (splitSegments)
 *           → round-trip guard → UF-03 (classifyPromptType)
 *
 * @param input  { rawText: string }
 * @returns      IF01Output with segments, structures, promptType, strategy
 * @throws       IF01Error if rawText is empty or round-trip fails
 *
 * @example
 * const out = runIF01InputPipeline({ rawText: "너는 어시스턴트이다. <system>규칙</system>" });
 * out.promptType     // → "system"
 * out.segments[0]    // → { text: "너는 어시스턴트이다. ", type: "translatable", ... }
 */
export function runIF01InputPipeline(input: IF01Input): IF01Output {
  const { rawText } = input;

  // ── Guard ──────────────────────────────────────────────────
  if (!rawText || rawText.trim().length === 0) {
    throw new IF01Error("rawText must not be empty");
  }
  if (rawText.length > 80_000) {
    // ~10 000 tokens × ~8 chars/token for Korean
    throw new IF01Error(
      `rawText too long: ${rawText.length} chars (limit ~80 000). Split into smaller chunks.`
    );
  }

  // ── UF-01: Structure Detector ──────────────────────────────
  const structures = detectStructures(rawText);

  // ── UF-02: Segment Splitter ────────────────────────────────
  const segments = splitSegments(rawText, structures);

  // ── Postcondition: Round-trip guard (REQ-002) ──────────────
  try {
    verifyRoundTrip(rawText, segments);
  } catch (e) {
    throw new IF01Error(
      `Round-trip verification failed — segment reconstruction does not match original text. ${(e as Error).message}`
    );
  }

  // ── UF-03: Prompt Type Classifier ─────────────────────────
  const { promptType, translationStrategy } = classifyPromptType(rawText, segments);

  // ── Derived stat ───────────────────────────────────────────
  const translatableCharCount = segments
    .filter((s) => s.type === "translatable")
    .reduce((acc, s) => acc + s.text.length, 0);

  return {
    segments,
    structures,
    promptType,
    translationStrategy,
    translatableCharCount,
  };
}

// ─── Postcondition assertion (internal use / testing) ────────

/**
 * Assert IF-01 output satisfies its I/O contract.
 * Throws IF01Error on any violation.
 */
export function assertIF01Postcondition(rawText: string, output: IF01Output): void {
  // 1. Round-trip must hold
  const reconstructed = output.segments.map((s) => s.text).join("");
  if (reconstructed !== rawText) {
    throw new IF01Error("Postcondition FAIL: segment round-trip mismatch");
  }

  // 2. Every segment must have a non-empty text
  if (output.segments.some((s) => s.text === "")) {
    throw new IF01Error("Postcondition FAIL: empty segment detected");
  }

  // 3. promptType must be one of the allowed values
  if (!["system", "user", "mixed"].includes(output.promptType)) {
    throw new IF01Error(`Postcondition FAIL: invalid promptType "${output.promptType}"`);
  }
}
