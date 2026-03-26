/**
 * IF-03: CrossCheck & Reporting
 * UF-09  Back Translator
 * UF-10  Semantic Diff
 * UF-11  Quality Scorer
 * UF-12  Token Counter
 */

import {
  DiffResult,
  AlignedPair,
  DiffHighlight,
  QualityReport,
  TokenComparison,
  Glossary,
} from "../types";
import { ollamaGenerate } from "../llm/ollamaClient";
import { extractTerms } from "../glossary/loader";
import { detectStructures } from "./inputPipeline";

// ─────────────────────────────────────────────────────────────
// UF-09: Back Translator
// ─────────────────────────────────────────────────────────────

/**
 * UF-09 — Translate an English prompt back to Korean for cross-check.
 *
 * @param englishText  Translated English prompt.
 * @param baseUrl      Ollama server URL.
 * @param model        Model name.
 * @returns            Korean back-translation string.
 *
 * @example
 * const kr = await backTranslate("You MUST respond in JSON.", "http://localhost:11434", "qwen2.5:7b");
 * // → "반드시 JSON으로 응답해야 합니다."
 */
export async function backTranslate(
  text: string,
  baseUrl: string,
  model: string,
  direction: "kr-to-en" | "en-to-kr" = "kr-to-en"
): Promise<string> {
  if (!text || text.trim() === "") return "";

  // Back-translation reverses the forward direction:
  //   KR→EN forward  ⟹  back-translate EN→KR
  //   EN→KR forward  ⟹  back-translate KR→EN
  const prompt = direction === "en-to-kr"
    ? `You are a translation assistant.
Translate the following Korean text back into English accurately.
Preserve all formatting (Markdown, XML tags, placeholders like {{variable}}).
OUTPUT: English text only. No explanations.

KOREAN TEXT:
${text}`
    : `You are a Korean language translation assistant.
Translate the following English LLM prompt into Korean accurately.
Preserve all formatting (Markdown, XML tags, placeholders like {{variable}}).
OUTPUT: Korean text only. No explanations.

ENGLISH TEXT:
${text}`;

  const result = await ollamaGenerate(baseUrl, { model, prompt, stream: false });
  return result.trim();
}

// ─────────────────────────────────────────────────────────────
// UF-10: Semantic Diff
// ─────────────────────────────────────────────────────────────

/**
 * UF-10 — Compare original Korean text with back-translated Korean sentence-by-sentence.
 *
 * Uses normalized Levenshtein similarity as a proxy for semantic similarity.
 * For production accuracy, replace with LLM-based semantic similarity.
 *
 * @param original        Original Korean prompt.
 * @param backTranslated  Back-translated Korean from UF-09.
 * @returns               DiffResult with aligned pairs and highlight annotations.
 */
export function semanticDiff(original: string, backTranslated: string): DiffResult {
  if (!backTranslated || backTranslated.trim() === "") {
    return { alignedPairs: [], overallSimilarity: 0, highlights: [] };
  }

  const origSentences = splitSentences(original);
  const backSentences = splitSentences(backTranslated);

  const maxLen = Math.max(origSentences.length, backSentences.length);
  const alignedPairs: AlignedPair[] = [];
  const highlights: DiffHighlight[] = [];

  for (let i = 0; i < maxLen; i++) {
    const orig = origSentences[i] ?? "";
    const back = backSentences[i] ?? "";
    const similarity = levenshteinSimilarity(orig, back);

    alignedPairs.push({ original: orig, back, similarity });

    if (similarity < 0.5) {
      highlights.push({ sentenceIndex: i, severity: "error", originalSentence: orig, backSentence: back, similarity });
    } else if (similarity < 0.7) {
      highlights.push({ sentenceIndex: i, severity: "warning", originalSentence: orig, backSentence: back, similarity });
    }
    // similarity >= 0.7 → "info" or no highlight needed
  }

  const overallSimilarity =
    alignedPairs.length === 0
      ? 0
      : alignedPairs.reduce((sum, p) => sum + p.similarity, 0) / alignedPairs.length;

  return { alignedPairs, overallSimilarity, highlights };
}

/** Split Korean text into sentences at sentence-ending punctuation. */
function splitSentences(text: string): string[] {
  // Split on Korean/English sentence delimiters
  return text
    .split(/(?<=[.!?。？！\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Normalized Levenshtein similarity: 1.0 = identical, 0.0 = completely different. */
function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0.0;

  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  return 1 - dist / maxLen;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  // Use flat array for performance
  const dp = new Array<number>((m + 1) * (n + 1));
  for (let i = 0; i <= m; i++) dp[i * (n + 1)] = i;
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i * (n + 1) + j] = Math.min(
        dp[(i - 1) * (n + 1) + j] + 1,
        dp[i * (n + 1) + (j - 1)] + 1,
        dp[(i - 1) * (n + 1) + (j - 1)] + cost
      );
    }
  }
  return dp[m * (n + 1) + n];
}

// ─────────────────────────────────────────────────────────────
// UF-11: Quality Scorer
// ─────────────────────────────────────────────────────────────

/** Scoring weights (sum = 1.0) */
const WEIGHTS = {
  glossaryPreservation: 0.30,
  intensityAccuracy: 0.25,
  structurePreservation: 0.20,
  semanticFidelity: 0.25,
} as const;

/**
 * UF-11 — Compute multi-dimensional translation quality scores.
 *
 * Acceptance criteria: glossaryPreservation ≥ 0.95, intensityAccuracy ≥ 0.90,
 * structurePreservation ≥ 0.98, semanticFidelity ≥ 0.85.
 *
 * @param original      Original Korean text.
 * @param translated    Translated English text.
 * @param glossary      Merged glossary used for translation.
 * @param diffResult    Output of UF-10 semanticDiff().
 * @returns             QualityReport with per-dimension and overall scores.
 */
export function scoreQuality(
  original: string,
  translated: string,
  glossary: Glossary,
  diffResult: DiffResult
): QualityReport {
  const glossaryPreservation = scoreGlossaryPreservation(original, translated, glossary);
  const intensityAccuracy = scoreIntensityAccuracy(original, translated);
  const structurePreservation = scoreStructurePreservation(original, translated);
  const semanticFidelity = diffResult.overallSimilarity;

  // If glossary is empty, exclude it from weighted average
  let overallScore: number;
  if (glossaryPreservation === -1) {
    // Recompute without glossary weight, distributing it equally
    const adj = 1 / (1 - WEIGHTS.glossaryPreservation);
    overallScore =
      (intensityAccuracy * WEIGHTS.intensityAccuracy +
        structurePreservation * WEIGHTS.structurePreservation +
        semanticFidelity * WEIGHTS.semanticFidelity) * adj;
  } else {
    overallScore =
      glossaryPreservation * WEIGHTS.glossaryPreservation +
      intensityAccuracy * WEIGHTS.intensityAccuracy +
      structurePreservation * WEIGHTS.structurePreservation +
      semanticFidelity * WEIGHTS.semanticFidelity;
  }

  return {
    glossaryPreservation,
    intensityAccuracy,
    structurePreservation,
    semanticFidelity,
    overallScore: Math.min(1, Math.max(0, overallScore)),
  };
}

function scoreGlossaryPreservation(
  original: string,
  translated: string,
  glossary: Glossary
): number {
  const terms = extractTerms(glossary);
  if (terms.size === 0) return -1; // N/A

  let hit = 0;
  let total = 0;
  for (const [kr, en] of terms) {
    if (original.includes(kr)) {
      total++;
      // Check if the English term appears in translation (case-insensitive)
      if (translated.toLowerCase().includes(en.toLowerCase())) hit++;
    }
  }
  return total === 0 ? -1 : hit / total;
}

/** Check that RFC 2119 keywords appear in translated text where Korean intensity expressions existed. */
const INTENSITY_CHECK_PAIRS: Array<{ krPattern: RegExp; enKeyword: RegExp }> = [
  { krPattern: /반드시/,    enKeyword: /\bMUST\b/ },
  { krPattern: /절대\s*하지\s*마|하지\s*말\s*것/, enKeyword: /\bNEVER\b|\bMUST\s*NOT\b/ },
  { krPattern: /하면\s*좋다|권장/, enKeyword: /\bSHOULD\b/ },
  { krPattern: /할\s*수\s*있다|선택적/, enKeyword: /\bMAY\b|\bOPTIONAL\b/ },
  { krPattern: /하지\s*않는\s*것이\s*좋다/, enKeyword: /\bSHOULD\s*NOT\b/ },
];

function scoreIntensityAccuracy(original: string, translated: string): number {
  let applicable = 0;
  let correct = 0;
  for (const { krPattern, enKeyword } of INTENSITY_CHECK_PAIRS) {
    if (krPattern.test(original)) {
      applicable++;
      if (enKeyword.test(translated)) correct++;
    }
  }
  return applicable === 0 ? 1.0 : correct / applicable;
}

function scoreStructurePreservation(original: string, translated: string): number {
  const origStructures = detectStructures(original);
  if (origStructures.length === 0) return 1.0;

  let preserved = 0;
  for (const s of origStructures) {
    if (translated.includes(s.content)) preserved++;
  }
  return preserved / origStructures.length;
}

// ─────────────────────────────────────────────────────────────
// UF-12: Token Counter
// ─────────────────────────────────────────────────────────────

/**
 * UF-12 — Count tokens for Korean and English texts and compute savings.
 *
 * Uses js-tiktoken with cl100k_base or o200k_base encoding.
 * Requirement: savings = (krTokens - enTokens) / krTokens * 100
 *
 * @param koreanText   Original Korean prompt.
 * @param englishText  Translated English prompt.
 * @param tokenizer    "cl100k" (GPT-4) or "o200k" (GPT-4o). Default "cl100k".
 * @returns            TokenComparison with token counts and savings.
 */
export async function countTokens(
  koreanText: string,
  englishText: string,
  tokenizer: "cl100k" | "o200k" = "cl100k"
): Promise<TokenComparison> {
  // Dynamic import to avoid bundling issues in VS Code
  let krTokens: number;
  let enTokens: number;

  try {
    const { getEncoding } = await import("js-tiktoken");
    const enc = getEncoding(tokenizer === "o200k" ? "o200k_base" : "cl100k_base");
    krTokens = enc.encode(koreanText).length;
    enTokens = enc.encode(englishText).length;
  } catch {
    // Fallback: character-based approximation if tiktoken unavailable
    krTokens = Math.ceil(koreanText.length / 1.5); // Korean chars ~1.5 tokens each
    enTokens = Math.ceil(englishText.length / 4);   // English ~4 chars per token
  }

  const savingsAbsolute = krTokens - enTokens;
  const savingsPct = krTokens === 0 ? 0 : (savingsAbsolute / krTokens) * 100;

  return { krTokens, enTokens, savingsPct, savingsAbsolute };
}
